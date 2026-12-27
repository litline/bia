import { AccessLevel, ApplicationPermission } from '../../../package';

/** Relation of `Application` that gives each permission */
export const PERMISSION_RELATIONS: Record<ApplicationPermission, string> = {
    use: 'app.use',
    configure: 'app.configure',
    manageMembers: 'app.manage_members',
    audit: 'app.audit',
};

/** Permission of `Resource` each level is */
export const LEVEL_PERMISSIONS: Record<AccessLevel, string> = { view: 'read', manage: 'update', grant: 'share' };
