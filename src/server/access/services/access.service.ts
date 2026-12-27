import { inject, injectable } from 'inversify';

import {
    Access,
    AccessArea,
    AccessAreaName,
    AccessHolder,
    AccessLevel,
    AccessLevels,
    AccessProfile,
    AccessUpdate,
    RelationTuple,
    RelationTuplePatch,
    RelationTuplesQuery,
} from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { RelationTupleTokens } from '../../keto/relation-tuple';
import { listAll } from '../../keto/relation-tuple/functions/list-all.function';
import { IRelationTupleService } from '../../keto/relation-tuple/interfaces';
import { IdentityTokens } from '../../kratos/identity';
import { IIdentityService } from '../../kratos/identity/interfaces';

import { AREAS, LEVEL_RELATIONS } from '../consts/areas.const';
import { UnknownProfileError } from '../errors/unknown-profile.error';
import { nameIdentities } from '../functions/name-identities.function';
import { planLevel } from '../functions/plan-level.function';
import { toAccessIdentity } from '../functions/to-access-identity.function';
import { toHolder } from '../functions/to-holder.function';
import { IAccessService } from '../interfaces';

const LEVELS = Object.entries(LEVEL_RELATIONS) as [AccessLevel, string][];

/**
 * Who can use each area of the administration, without knowing about tuples. In Keto an area is
 * `Resource:<app>/<area>` and a profile is `Role:<app>/<profile>`. A profile exists while it gives something
 */
@injectable()
export class AccessService implements IAccessService {
    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication'>,
        @inject(RelationTupleTokens.IRelationTupleService) private readonly relationTupleService: IRelationTupleService,
        @inject(IdentityTokens.IIdentityService) private readonly identityService: IIdentityService,
    ) {}

    public async get(only?: AccessAreaName[]): Promise<Access> {
        const names = [...AREAS.keys()].filter((area) => !only || only.includes(area));
        const areas = await Promise.all(names.map((area) => this.area(area)));
        const [profiles, administrators] = only
            ? [[], []]
            : await Promise.all([this.profiles(areas), this.administrators()]);

        await this.nameIdentities([
            ...areas.flatMap(({ grants }) => grants.map(({ holder }) => holder)),
            ...profiles.flatMap(({ members }) => members),
            ...administrators,
        ]);

        return { areas, profiles, administrators };
    }

    public async search(search: string) {
        const { data } = await this.identityService.list({ search });

        return data.map((identity) => toAccessIdentity(identity));
    }

    public async planIdentity(identityId: string, { levels = {}, profiles }: AccessUpdate) {
        const areas = Object.entries(levels) as [AccessAreaName, AccessLevel | 'none'][];
        const changes = await Promise.all([
            ...areas.map(async ([area, level]) => {
                const object = this.areaObject(area);
                const current = await this.all({ namespace: 'Resource', object, subjectId: identityId });

                return planLevel(object, { kind: 'user', subjectId: identityId }, level, current);
            }),
            profiles ? this.planProfiles(identityId, profiles) : [],
        ]);
        const plan = changes.flat();

        // Taking away from who does not exist anymore is fine, giving is not
        if (plan.some(({ action }) => action === 'insert')) {
            await this.identityService.get(identityId);
        }

        return plan;
    }

    public async planProfile(profile: string, levels: AccessLevels) {
        const subjectSet = this.profileSubject(profile);
        const current = await this.grantsOf(profile);

        return [...AREAS.keys()].flatMap((area) => {
            const object = this.areaObject(area);

            return planLevel(
                object,
                { kind: 'role', subjectSet },
                levels[area] ?? 'none',
                current.filter((tuple) => tuple.namespace === 'Resource' && tuple.object === object),
            );
        });
    }

    /** Everything that names it, so another one with the same name does not get what this one had */
    public async planProfileDeletion(profile: string) {
        const { namespace, object } = this.profileSubject(profile);
        const tuples = await Promise.all([this.grantsOf(profile), this.all({ namespace, object })]);
        const unique = new Map(tuples.flat().map((tuple) => [JSON.stringify(tuple), tuple]));

        return [...unique.values()].map((tuple) => ({ action: 'delete' as const, tuple }));
    }

    public async apply(changes: RelationTuplePatch) {
        if (changes.length) {
            await this.relationTupleService.patch(changes);
        }
    }

    private areaObject(area: AccessAreaName) {
        return `${this.environment.ketoApplication}/${area}`;
    }

    private profileSubject(profile: string) {
        return { namespace: 'Role', object: `${this.environment.ketoApplication}/${profile}`, relation: '' };
    }

    /** What a profile gives, on anything */
    private grantsOf(profile: string) {
        const { namespace, object, relation } = this.profileSubject(profile);

        return this.all({ subjectSetNamespace: namespace, subjectSetObject: object, subjectSetRelation: relation });
    }

    private all(query: RelationTuplesQuery) {
        return listAll(this.relationTupleService, query);
    }

    private async planProfiles(identityId: string, wanted: string[]): Promise<RelationTuplePatch> {
        const prefix = `${this.environment.ketoApplication}/`;
        const tuple = { namespace: 'Role', relation: 'members_user', subjectId: identityId };
        const roles = new Set((await this.all(tuple)).map(({ object }) => object));
        const current = [...roles]
            .filter((object) => object.startsWith(prefix))
            .map((object) => object.slice(prefix.length));
        const added = wanted.filter((profile) => !current.includes(profile));

        await Promise.all(
            added.map(async (profile) => {
                // Otherwise it would get, without anybody noticing, whatever a profile with that name gives one day
                if (!(await this.grantsOf(profile)).length) {
                    throw new UnknownProfileError(profile);
                }
            }),
        );

        return [
            ...current
                .filter((profile) => !wanted.includes(profile))
                .map((profile) => ({ action: 'delete' as const, tuple: { ...tuple, object: `${prefix}${profile}` } })),
            ...added.map((profile) => ({
                action: 'insert' as const,
                tuple: { ...tuple, object: `${prefix}${profile}` },
            })),
        ];
    }

    private async area(area: AccessAreaName): Promise<AccessArea> {
        const object = this.areaObject(area);
        const tuples = await this.all({ namespace: 'Resource', object });
        const grants = tuples.flatMap((tuple) => {
            const [level] = LEVELS.find(([, relation]) => tuple.relation.startsWith(`${relation}_`)) ?? [];

            return level ? [{ level, holder: this.toHolder(tuple) }] : [];
        });
        const parents = tuples
            .filter(({ relation }) => relation === 'parents')
            .flatMap((tuple) => this.toHolder(tuple).subject ?? []);

        return {
            area,
            object,
            levels: AREAS.get(area)!,
            grants: this.unique(grants),
            parents: this.unique(parents),
        };
    }

    /** The ones that give something: there is nowhere else to find them */
    private async profiles(areas: AccessArea[]): Promise<AccessProfile[]> {
        const levels = new Map<string, AccessLevels>();

        for (const { area, grants } of areas) {
            // From the lowest to the highest, which is the one that counts
            for (const [level] of LEVELS) {
                grants
                    .filter((grant) => grant.level === level && grant.holder.profile)
                    .forEach(({ holder }) =>
                        levels.set(holder.profile!, { ...levels.get(holder.profile!), [area]: level }),
                    );
            }
        }

        const profiles = await Promise.all(
            [...levels].map(async ([name, profileLevels]) => ({
                name,
                levels: profileLevels,
                members: await this.membersOf(this.profileSubject(name).object),
            })),
        );

        return profiles.sort((a, b) => a.name.localeCompare(b.name));
    }

    private async administrators(): Promise<AccessHolder[]> {
        const tuples = await this.all({
            namespace: 'Application',
            object: this.environment.ketoApplication,
            relation: 'app.configure',
        });
        const holders = await Promise.all(
            tuples.map(async (tuple) =>
                tuple.subjectSet?.namespace === 'Role'
                    ? this.membersOf(tuple.subjectSet.object)
                    : [this.toHolder(tuple)],
            ),
        );

        return this.unique(holders.flat());
    }

    /** People of a role, and the groups or roles inside it, without opening them */
    private async membersOf(role: string) {
        const tuples = await this.all({ namespace: 'Role', object: role });

        return this.unique(tuples.map((tuple) => this.toHolder(tuple)));
    }

    private toHolder(tuple: RelationTuple) {
        return toHolder(this.environment.ketoApplication, tuple);
    }

    /** Keto lets the same tuple be written twice */
    private unique<T>(values: T[]): T[] {
        return [...new Map(values.map((value) => [JSON.stringify(value), value])).values()];
    }

    private async nameIdentities(holders: AccessHolder[]) {
        const identities = holders.flatMap(({ identity }) => identity ?? []);
        const names = await nameIdentities(
            this.identityService,
            identities.map(({ id }) => id),
        );

        identities.forEach((identity) => (identity.name = names.get(identity.id)));
    }
}
