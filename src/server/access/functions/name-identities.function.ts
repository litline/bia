import { IIdentityService } from '../../kratos/identity/interfaces';

import { toAccessIdentity } from './to-access-identity.function';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Most identities Kratos is asked for in one call */
const BATCH_SIZE = 100;

/** Name of each id: Keto only knows ids */
export async function nameIdentities(service: Pick<IIdentityService, 'list'>, all: string[]) {
    // Service accounts are not in Kratos, which rejects what is not a UUID
    const ids = [...new Set(all)].filter((id) => UUID.test(id));
    const batches = Array.from({ length: Math.ceil(ids.length / BATCH_SIZE) }, (_, index) =>
        ids.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
    );
    const pages = await Promise.all(batches.map((batch) => service.list({ ids: batch })));

    return new Map(pages.flatMap(({ data }) => data.map((identity) => [identity.id, toAccessIdentity(identity).name])));
}
