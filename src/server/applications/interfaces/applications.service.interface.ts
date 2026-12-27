import { AccessIdentity, ApplicationMember, ApplicationProfileSave, RelationTuplePatch } from '../../../package';

/** Who is asking for something */
export interface IApplicationActor {
    id: string;
    /** Of Bia: it can write any tuple by hand */
    everything: boolean;
    /** Of the application */
    admin: boolean;
    /** Can give and take the profiles that give what it already has */
    members: boolean;
}

/**
 * Permissions of any application that follows the same model as Bia: `Application:<app>` for the ones of all of it,
 * `Resource:<app>/<area>` for each part, and the profiles `Role:<app>/<profile>`. Which areas there are is only known
 * by the application.
 * What changes something is split in two, as in the accesses of Bia: the tuples to change and doing it
 */
export interface IApplicationsService {
    actor: (application: string, identityId: string) => Promise<IApplicationActor>;
    /** Whoever has some profile, with its name */
    members: (application: string) => Promise<ApplicationMember[]>;
    search: (search: string) => Promise<AccessIdentity[]>;
    /**
     * Every profile it will have. Rejected with an UnknownProfileError, a NotCoveredError or, when it is itself and
     * would stop administrating, a LastAdministratorError
     */
    planMember: (
        application: string,
        actor: IApplicationActor,
        identityId: string,
        profiles: string[],
    ) => Promise<RelationTuplePatch>;
    planProfile: (
        application: string,
        actor: IApplicationActor,
        profile: string,
        save: ApplicationProfileSave,
    ) => Promise<RelationTuplePatch>;
    planProfileDeletion: (
        application: string,
        actor: IApplicationActor,
        profile: string,
    ) => Promise<RelationTuplePatch>;
    apply: (changes: RelationTuplePatch) => Promise<void>;
}
