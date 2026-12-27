import { parseTuple } from '../../../ssr/app/admin/keto/functions/parse-tuple.function';

import { toCheck } from './to-check.function';

describe('toCheck', () => {
    it.each([
        ['Application:shop#app.manage_members@Role:shop/x#', 'Application shop manageMembers'],
        ['Resource:shop/orders#viewers_role@Role:shop/x#', 'Resource shop/orders read'],
        ['Resource:shop/orders#editors_role@Role:shop/x#', 'Resource shop/orders update'],
        ['Resource:shop/orders#owners_role@Role:shop/x#', 'Resource shop/orders share'],
    ])('should ask for what %s gives', (text, expected) => {
        const { namespace, object, relation } = toCheck('shop', parseTuple(text)!)!;

        expect(`${namespace} ${object} ${relation}`).toBe(expected);
    });

    it.each([
        'Application:bia#app.configure@Role:shop/x#',
        'Application:shop#app.other@Role:shop/x#',
        'Resource:shop/orders#parents@Resource:shop#',
        'Resource:shopping/orders#viewers_role@Role:shop/x#',
        'Role:shop/y#members_role@Role:shop/x#',
    ])('should not know what %s gives', (text) => {
        expect(toCheck('shop', parseTuple(text)!)).toBeUndefined();
    });
});
