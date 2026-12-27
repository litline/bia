import { RelationTuple, RelationTuplesQuery } from '../src/package';

import { parseTuple } from '../src/ssr/app/admin/keto/functions/parse-tuple.function';

import { getRelationTupleService } from './keto-service.mock';

/** Makes the service answer with some tuples, one per page */
export function answerTuples(service: ReturnType<typeof getRelationTupleService>, ...texts: string[]) {
    const tuples = texts.map((text) => parseTuple(text)!);

    service.list.mockImplementation(async ({ pageToken, ...query }: RelationTuplesQuery) => {
        const matches = (tuple: RelationTuple) => {
            const { subjectSet, ...rest } = tuple;
            const fields: Record<string, unknown> = {
                ...rest,
                subjectSetNamespace: subjectSet?.namespace,
                subjectSetObject: subjectSet?.object,
                subjectSetRelation: subjectSet?.relation,
            };

            return Object.entries(query).every(([name, value]) => value === undefined || fields[name] === value);
        };
        const found = tuples.filter(matches);
        const index = Number(pageToken ?? 0);

        return {
            data: found.slice(index, index + 1),
            nextPageToken: index + 1 < found.length ? `${index + 1}` : undefined,
        };
    });
}
