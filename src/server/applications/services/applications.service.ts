import { inject, injectable } from 'inversify';

import {
    AccessLevel,
    ApplicationMember,
    ApplicationPermission,
    ApplicationProfileSave,
    RelationTuple,
    RelationTuplePatch,
    RelationTuplesQuery,
} from '../../../package';

import { nameIdentities } from '../../access/functions/name-identities.function';
import { planLevel } from '../../access/functions/plan-level.function';
import { toAccessIdentity } from '../../access/functions/to-access-identity.function';
import { UnknownProfileError } from '../../access/errors/unknown-profile.error';
import { AuthTokens, IAuthService } from '../../auth';
import { IKetoCheck, IKetoService, KetoTokens } from '../../keto';
import { RelationTupleTokens } from '../../keto/relation-tuple';
import { listAll } from '../../keto/relation-tuple/functions/list-all.function';
import { IRelationTupleService } from '../../keto/relation-tuple/interfaces';
import { IdentityTokens } from '../../kratos/identity';
import { IIdentityService } from '../../kratos/identity/interfaces';

import { PERMISSION_RELATIONS } from '../consts/permissions.const';
import { LastAdministratorError } from '../errors/last-administrator.error';
import { NotCoveredError } from '../errors/not-covered.error';
import { toCheck } from '../functions/to-check.function';
import { IApplicationActor, IApplicationsService } from '../interfaces';

const MEMBERS = 'members_user';

const key = (tuple: RelationTuple) => JSON.stringify(tuple);

@injectable()
export class ApplicationsService implements IApplicationsService {
    constructor(
        @inject(AuthTokens.IAuthService) private readonly authService: Pick<IAuthService, 'isAdmin'>,
        @inject(KetoTokens.IKetoService) private readonly ketoService: Pick<IKetoService, 'checkAll'>,
        @inject(RelationTupleTokens.IRelationTupleService) private readonly relationTupleService: IRelationTupleService,
        @inject(IdentityTokens.IIdentityService) private readonly identityService: IIdentityService,
    ) {}

    public async actor(application: string, id: string) {
        const wanted: ApplicationPermission[] = ['configure', 'manageMembers'];
        const [everything, [configure, members]] = await Promise.all([
            this.authService.isAdmin(id),
            this.ketoService.checkAll(
                wanted.map((relation) => ({ namespace: 'Application', object: application, relation, subjectId: id })),
            ),
        ]);
        const admin = everything || configure;

        return { id, everything, admin, members: admin || members };
    }

    public async members(application: string) {
        const prefix = `${application}/`;
        // Keto can not look for the start of a name
        const tuples = await this.all({ namespace: 'Role', relation: MEMBERS });
        const members = new Map<string, Set<string>>();

        for (const { object, subjectId } of tuples) {
            if (subjectId && object.startsWith(prefix)) {
                members.set(subjectId, (members.get(subjectId) ?? new Set()).add(object.slice(prefix.length)));
            }
        }

        const names = await nameIdentities(this.identityService, [...members.keys()]);

        return [...members].map(([id, profiles]): ApplicationMember => ({
            id,
            name: names.get(id),
            profiles: [...profiles].sort(),
        }));
    }

    public async search(search: string) {
        const { data } = await this.identityService.list({ search });

        return data.map(toAccessIdentity);
    }

    public async planMember(application: string, actor: IApplicationActor, identityId: string, profiles: string[]) {
        const prefix = `${application}/`;
        const roles = await this.all({ namespace: 'Role', relation: MEMBERS, subjectId: identityId });
        const current = [...new Set(roles.map(({ object }) => object))]
            .filter((object) => object.startsWith(prefix))
            .map((object) => object.slice(prefix.length));
        const added = profiles.filter((profile) => !current.includes(profile));
        const removed = current.filter((profile) => !profiles.includes(profile));

        if (!added.length && !removed.length) {
            return [];
        }

        const grants = new Map(
            await Promise.all(
                [...new Set([...current, ...added])].map(
                    async (profile) => [profile, await this.grantsOf(application, profile)] as const,
                ),
            ),
        );
        const unknown = added.find((profile) => !grants.get(profile)!.length);

        if (unknown) {
            throw new UnknownProfileError(unknown);
        }

        await this.checkCovered(application, actor, [...grants.values()].flat());
        // It can also have it without any profile
        await this.checkTarget(application, actor, identityId);

        if (identityId === actor.id) {
            const configures = (names: string[]) =>
                names.some((profile) => grants.get(profile)!.some((tuple) => this.configures(application, tuple)));

            if (configures(current) && !configures(profiles)) {
                throw new LastAdministratorError();
            }
        }

        // Taking away from who does not exist anymore is fine, giving is not
        if (added.length) {
            await this.identityService.get(identityId);
        }

        const change = (action: 'insert' | 'delete') => (profile: string) => ({
            action,
            tuple: { namespace: 'Role', object: `${prefix}${profile}`, relation: MEMBERS, subjectId: identityId },
        });

        return [...removed.map(change('delete')), ...added.map(change('insert'))];
    }

    public async planProfile(
        application: string,
        actor: IApplicationActor,
        profile: string,
        { permissions, levels }: ApplicationProfileSave,
    ) {
        const prefix = `${application}/`;
        const subjectSet = this.subject(application, profile);
        const grants = await this.grantsOf(application, profile);
        const current = grants.filter((tuple) => toCheck(application, tuple));

        if (!permissions.includes('configure')) {
            await this.checkStays(application, actor, profile, current);
        }

        const held = new Set(
            current.filter(({ namespace }) => namespace === 'Application').map(({ relation }) => relation),
        );
        const wanted = new Set(permissions.map((permission) => PERMISSION_RELATIONS[permission]));
        const change = (action: 'insert' | 'delete') => (relation: string) => ({
            action,
            tuple: { namespace: 'Application', object: application, relation, subjectSet },
        });
        const areas = current.filter(({ namespace }) => namespace === 'Resource').map(({ object }) => object);
        const objects = new Set([...areas, ...Object.keys(levels).map((area) => `${prefix}${area}`)]);

        return [
            ...[...held].filter((relation) => !wanted.has(relation)).map(change('delete')),
            ...[...wanted].filter((relation) => !held.has(relation)).map(change('insert')),
            ...[...objects].flatMap((object) =>
                planLevel(
                    object,
                    { kind: 'role', subjectSet },
                    (levels[object.slice(prefix.length)] as AccessLevel | 'none' | undefined) ?? 'none',
                    current.filter((tuple) => tuple.namespace === 'Resource' && tuple.object === object),
                ),
            ),
        ];
    }

    /** Everything that names it, so another one with the same name does not get what this one had */
    public async planProfileDeletion(application: string, actor: IApplicationActor, profile: string) {
        const { namespace, object } = this.subject(application, profile);
        const [grants, members] = await Promise.all([
            this.grantsOf(application, profile),
            this.all({ namespace, object }),
        ]);

        if (!grants.length && !members.length) {
            throw new UnknownProfileError(profile);
        }

        await this.checkCovered(application, actor, grants);
        await this.checkStays(application, actor, profile, grants);

        const tuples = new Map([...grants, ...members].map((tuple) => [key(tuple), tuple]));

        return [...tuples.values()].map((tuple) => ({ action: 'delete' as const, tuple }));
    }

    public async apply(changes: RelationTuplePatch) {
        if (changes.length) {
            await this.relationTupleService.patch(changes);
        }
    }

    private subject(application: string, profile: string) {
        return { namespace: 'Role', object: `${application}/${profile}`, relation: '' };
    }

    /** What a profile gives, on anything */
    private grantsOf(application: string, profile: string) {
        const { namespace, object, relation } = this.subject(application, profile);

        return this.all({ subjectSetNamespace: namespace, subjectSetObject: object, subjectSetRelation: relation });
    }

    private all(query: RelationTuplesQuery) {
        return listAll(this.relationTupleService, query);
    }

    private configures(application: string, { namespace, object, relation }: RelationTuple) {
        return namespace === 'Application' && object === application && relation === PERMISSION_RELATIONS.configure;
    }

    /** Nobody decides about something that it does not have */
    private async checkCovered(application: string, actor: IApplicationActor, grants: RelationTuple[]) {
        if (actor.everything) {
            return;
        }

        const checks = grants.map((tuple) => toCheck(application, tuple));

        // A profile can also give something in another application
        if (checks.includes(undefined)) {
            throw new NotCoveredError();
        }

        if (actor.admin) {
            return;
        }

        const unique = new Map(
            (checks as Omit<IKetoCheck, 'subjectId'>[]).map((check) => [JSON.stringify(check), check]),
        );
        const allowed = await this.ketoService.checkAll(
            [...unique.values()].map((check) => ({ ...check, subjectId: actor.id })),
        );

        if (allowed.includes(false)) {
            throw new NotCoveredError();
        }
    }

    private async checkTarget(application: string, actor: IApplicationActor, identityId: string) {
        if (!actor.admin && (await this.actor(application, identityId)).admin) {
            throw new NotCoveredError();
        }
    }

    /** Whoever administrates thanks to a profile does not leave itself out. So there is always one left */
    private async checkStays(application: string, actor: IApplicationActor, profile: string, grants: RelationTuple[]) {
        if (!grants.some((tuple) => this.configures(application, tuple))) {
            return;
        }

        const { namespace, object } = this.subject(application, profile);
        const mine = await this.all({ namespace, object, relation: MEMBERS, subjectId: actor.id });

        if (mine.length) {
            throw new LastAdministratorError();
        }
    }
}
