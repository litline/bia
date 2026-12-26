import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { RecoveryEmail } from '../../../../package';

import { pickLanguage } from '../../../../ssr/app/common/i18n/pick-language.function';
import { BaseError } from '../../../crosscutting/common/errors/base-error';

import { BadRequestHTTPResponse, CreatedHTTPResponse } from '../../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPResponse, IHTTPRoute } from '../../../crosscutting/http-server/interfaces';
import { IOryErrorService, OryTokens } from '../../../crosscutting/ory';

import { IdentityTokens } from '../identity.tokens';
import { IIdentityRecoveryEmailController, IIdentityService } from '../interfaces';

@injectable()
export class IdentityRecoveryEmailController implements IIdentityRecoveryEmailController {
    public readonly path = '/recovery-email';
    public routes: IHTTPRoute[];

    constructor(
        @inject(IdentityTokens.IIdentityService) private readonly identityService: IIdentityService,
        @inject(OryTokens.IOryErrorService) private readonly oryErrorService: IOryErrorService,
    ) {
        this.routes = [
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                path: '',
                audit: 'identity.recovery_email',
                // Only administrators, like the code
            },
        ];
    }

    public async create(req: Request, res: Response) {
        let response: IHTTPResponse<RecoveryEmail | BaseError>;
        const { identityId } = req.params as { identityId: string };
        // The one of who sends it: Kratos does not know the one of the user
        const language = pickLanguage(req.headers.cookie, req.headers['accept-language']);

        try {
            const recoveryEmail = await this.identityService.recoveryEmail(identityId, language);
            response = recoveryEmail
                ? new CreatedHTTPResponse(recoveryEmail)
                : new BadRequestHTTPResponse([], 'The identity has no email to recover the account with.');
        } catch (error) {
            response = await this.oryErrorService.toResponse(error);
        }

        response.reply(res);
    }
}
