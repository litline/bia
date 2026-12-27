import { RelationTuple, RelationTuplesQuery } from '../../../../package';

import { IRelationTupleService } from '../interfaces';

/** Tuples of every page */
export async function listAll(service: Pick<IRelationTupleService, 'list'>, query: RelationTuplesQuery) {
    const tuples: RelationTuple[] = [];
    let pageToken: string | undefined;

    do {
        const page = await service.list({ ...query, pageToken });
        tuples.push(...page.data);
        pageToken = page.nextPageToken;
    } while (pageToken);

    return tuples;
}
