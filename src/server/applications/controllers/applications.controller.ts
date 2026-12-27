import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ApplicationMemberSave, ApplicationProfileSave, RelationTuplePatch } from '../../../package';

import { UnknownProfileError } from '../../access/errors/unknown-profile.error';
import { AuthTokens, ICurrentSession } from '../../auth';

import { audit } from '../../crosscutting/audit';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';

import {
    BadRequestHTTPResponse,
    ConflictHTTPResponse,
    ForbiddenHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IOryErrorService, OryTokens } from '../../crosscutting/ory';

import { toAuditTuple } from '../../keto/relation-tuple/functions/to-audit-tuple.function';

import { ApplicationsTokens } from '../applications.tokens';
import { LastAdministratorError } from '../errors/last-administrator.error';
import { NotCoveredError } from '../errors/not-covered.error';
import { IApplicationActor, IApplicationsController, IApplicationsService } from '../interfaces';
import { APPLICATION, MEMBER, MEMBER_SAVE, PROFILE, PROFILE_SAVE, SEARCH } from '../schemas';

/**
 * Permissions of the other applications, for their own administration screens. It does not need any permission of Bia:
 * whoever has `configure` on the application does everything, and whoever has `manageMembers` gives and takes the
 * profiles that do not have more than it has
 */
@injectable()
export class ApplicationsController implements IApplicationsController {
    public readonly path = '/api/applications/:application';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(CommonTokens.IValidateOrigin) validateOrigin: IHTTPMiddleware,
        @inject(AuthTokens.IValidateSession) validateSession: IHTTPMiddleware,
        @inject(ApplicationsTokens.IApplicationsService) private readonly applicationsService: IApplicationsService,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication'>,
        @inject(OryTokens.IOryErrorService) private readonly oryErrorService: IOryErrorService,
    ) {
        const members = this.allow('members');
        const admin = this.allow('admin');

        this.middlewares = { before: [validateOrigin, validateSession] };
        this.routes = [
            {
                method: EHTTPMethod.GET,
                action: this.answer(this.members),
                path: '/members',
                middlewares: { before: [new ValidateParams(APPLICATION), members] },
            },
            {
                method: EHTTPMethod.PUT,
                action: this.answer(this.saveMember),
                path: '/members/:identityId',
                audit: 'access.update',
                middlewares: { before: [new ValidateParams(MEMBER), new ValidateBody(MEMBER_SAVE), members] },
            },
            {
                method: EHTTPMethod.GET,
                action: this.answer(this.search),
                path: '/identities',
                middlewares: { before: [new ValidateParams(APPLICATION), new ValidateQuery(SEARCH), members] },
            },
            {
                method: EHTTPMethod.PUT,
                action: this.answer(this.saveProfile),
                path: '/profiles/:profile',
                audit: 'access.update',
                middlewares: { before: [new ValidateParams(PROFILE), new ValidateBody(PROFILE_SAVE), admin] },
            },
            {
                method: EHTTPMethod.DELETE,
                action: this.answer(this.deleteProfile),
                path: '/profiles/:profile',
                audit: 'access.update',
                middlewares: { before: [new ValidateParams(PROFILE), admin] },
            },
        ];
    }

    /** Leaves who it is in `response.locals` */
    private allow(right: 'admin' | 'members'): IHTTPMiddleware {
        return {
            handle: async ({ params }: Request, response: Response, next: NextFunction) => {
                const application = params['application'] as string;
                const { identity } = response.locals['session'] as ICurrentSession;

                // Bia has its own accesses, with its own rules
                if (application === this.environment.ketoApplication) {
                    new ForbiddenHTTPResponse('The accesses of Bia are in /api/admin/access.').reply(response);
                    return;
                }

                try {
                    const actor = await this.applicationsService.actor(application, identity.id);

                    if (!actor[right]) {
                        new ForbiddenHTTPResponse(
                            right === 'admin'
                                ? 'Only its administrators can do it.'
                                : 'You can not manage who uses it.',
                        ).reply(response);
                        return;
                    }

                    response.locals['actor'] = actor;
                } catch (error) {
                    (await this.oryErrorService.toResponse(error)).reply(response);
                    return;
                }

                next();
            },
        };
    }

    /** The action, with its errors answered */
    private answer(action: (request: Request, response: Response) => Promise<HTTPResponse<unknown>>) {
        return async (request: Request, response: Response) => {
            const answered = await action.call(this, request, response).catch((error: unknown) => {
                if (error instanceof UnknownProfileError) {
                    return new BadRequestHTTPResponse([], error.message);
                }

                if (error instanceof NotCoveredError) {
                    return new ForbiddenHTTPResponse(error.message);
                }

                return error instanceof LastAdministratorError
                    ? new ConflictHTTPResponse(error.message)
                    : this.oryErrorService.toResponse(error);
            });

            answered.reply(response);
        };
    }

    private async members({ params }: Request) {
        return new HTTPResponse(await this.applicationsService.members(params['application'] as string), {});
    }

    private async search({ query }: Request) {
        return new HTTPResponse(await this.applicationsService.search(query['search'] as string), {});
    }

    private async saveMember({ params, body }: Request, response: Response) {
        const { application, identityId } = params as { application: string; identityId: string };
        const { profiles } = body as ApplicationMemberSave;

        return this.apply(
            response,
            await this.applicationsService.planMember(application, this.actor(response), identityId, profiles),
        );
    }

    private async saveProfile({ params, body }: Request, response: Response) {
        const { application, profile } = params as { application: string; profile: string };
        const save = body as ApplicationProfileSave;

        // It would not exist: Keto only stores what it gives
        if (!save.permissions.length && Object.values(save.levels).every((level) => level === 'none')) {
            return new BadRequestHTTPResponse([], 'A profile has to give something.');
        }

        return this.apply(
            response,
            await this.applicationsService.planProfile(application, this.actor(response), profile, save),
        );
    }

    private async deleteProfile({ params }: Request, response: Response) {
        const { application, profile } = params as { application: string; profile: string };

        return this.apply(
            response,
            await this.applicationsService.planProfileDeletion(application, this.actor(response), profile),
        );
    }

    /** Each tuple gives or takes a permission: each one has its line, like when they are written by hand */
    private async apply(response: Response, changes: RelationTuplePatch) {
        audit(
            response,
            ...changes.map(({ action, tuple }) => ({
                action: action === 'insert' ? ('tuple.create' as const) : ('tuple.delete' as const),
                ...toAuditTuple(tuple),
            })),
        );
        await this.applicationsService.apply(changes);

        return new NoContentHTTPResponse();
    }

    private actor(response: Response) {
        return response.locals['actor'] as IApplicationActor;
    }
}
