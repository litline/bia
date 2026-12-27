import { AccessLevel, RelationTuple } from '../../../package';

import { LEVEL_RELATIONS } from '../../access/consts/areas.const';
import { IKetoCheck } from '../../keto';

import { LEVEL_PERMISSIONS, PERMISSION_RELATIONS } from '../consts/permissions.const';

const LEVELS = Object.entries(LEVEL_RELATIONS) as [AccessLevel, string][];

/**
 * What to ask Keto to know if someone already has what a tuple of an application gives. Nothing when it gives
 * something outside of the application, or that we do not know: only administrators of Bia decide about that
 */
export function toCheck(
    application: string,
    { namespace, object, relation }: RelationTuple,
): Omit<IKetoCheck, 'subjectId'> | undefined {
    if (namespace === 'Application' && object === application) {
        const [permission] = Object.entries(PERMISSION_RELATIONS).find(([, name]) => name === relation) ?? [];

        return permission ? { namespace, object, relation: permission } : undefined;
    }

    if (namespace === 'Resource' && object.startsWith(`${application}/`)) {
        const [level] = LEVELS.find(([, name]) => relation.startsWith(`${name}_`)) ?? [];

        return level && { namespace, object, relation: LEVEL_PERMISSIONS[level] };
    }

    return undefined;
}
