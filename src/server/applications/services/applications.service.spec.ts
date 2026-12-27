import { getAuthService } from '@mocks/auth-service.mock';
import { getIdentity } from '@mocks/identity.mock';
import { getIdentityService } from '@mocks/identity-service.mock';
import { answerTuples } from '@mocks/keto-memory.mock';
import { getRelationTupleService } from '@mocks/keto-service.mock';

import { RelationTuplePatch } from '../../../package';

import { tupleText } from '../../../ssr/app/admin/keto/functions/tuple-text.function';

import { UnknownProfileError } from '../../access/errors/unknown-profile.error';
import { IKetoCheck } from '../../keto';

import { LastAdministratorError } from '../errors/last-administrator.error';
import { NotCoveredError } from '../errors/not-covered.error';

import { ApplicationsService } from './applications.service';

const ADA = 'aaaaaaaa-0000-4000-8000-000000000000';
const BEA = 'bbbbbbbb-0000-4000-8000-000000000000';

const PROFILES = [
    'Application:shop#app.configure@Role:shop/admin#',
    'Application:shop#app.use@Role:shop/seller#',
    'Resource:shop/orders#editors_role@Role:shop/seller#',
    'Application:shop#app.use@Role:shop/reader#',
];
const MANAGER = { id: ADA, everything: false, admin: false, members: true };
const ADMIN = { ...MANAGER, admin: true };
const BIA = { ...ADMIN, everything: true };

describe('ApplicationsService', () => {
    const tupleService = getRelationTupleService();
    const identityService = getIdentityService();
    const authService = getAuthService();
    const checkAll = vi.fn<(checks: IKetoCheck[]) => Promise<boolean[]>>();
    const service = new ApplicationsService(authService, { checkAll }, tupleService, identityService);

    const answer = (...texts: string[]) => answerTuples(tupleService, ...PROFILES, ...texts);
    /** What Keto allows, as `<who> <relation> <object>` */
    const allow = (...allowed: string[]) =>
        checkAll.mockImplementation(async (checks) =>
            checks.map(({ subjectId, relation, object }) => allowed.includes(`${subjectId} ${relation} ${object}`)),
        );
    const texts = (plan: RelationTuplePatch) => plan.map(({ action, tuple }) => `${action} ${tupleText(tuple)}`).sort();

    beforeEach(() => {
        authService.isAdmin.mockReset().mockResolvedValue(false);
        identityService.list.mockReset().mockResolvedValue({ data: [getIdentity({ id: ADA })] });
        identityService.get.mockReset().mockResolvedValue(getIdentity());
        tupleService.patch.mockReset();
        allow();
    });

    describe('ApplicationsService actor', () => {
        it.each([
            ['nobody', false, [], { everything: false, admin: false, members: false }],
            ['who manages its people', false, [`${ADA} manageMembers shop`], { admin: false, members: true }],
            ['its administrators', false, [`${ADA} configure shop`], { everything: false, admin: true, members: true }],
            ['the administrators of Bia', true, [], { everything: true, admin: true, members: true }],
        ])('should know %s', async (_name, bia, allowed, expected) => {
            authService.isAdmin.mockResolvedValue(bia);
            allow(...allowed);

            await expect(service.actor('shop', ADA)).resolves.toMatchObject({ id: ADA, ...expected });
        });
    });

    describe('ApplicationsService members', () => {
        it('should join the profiles of each one, with its name', async () => {
            answer(
                `Role:shop/seller#members_user@${ADA}`,
                `Role:shop/admin#members_user@${ADA}`,
                `Role:shop/reader#members_user@${BEA}`,
                `Role:other/reader#members_user@${BEA}`,
            );

            await expect(service.members('shop')).resolves.toStrictEqual([
                { id: ADA, name: expect.any(String), profiles: ['admin', 'seller'] },
                { id: BEA, name: undefined, profiles: ['reader'] },
            ]);
        });

        it('should search with only the name', async () => {
            await expect(service.search('ada')).resolves.toStrictEqual([{ id: ADA, name: expect.any(String) }]);
        });
    });

    describe('ApplicationsService planMember', () => {
        it('should give the ones that are missing and take the rest', async () => {
            answer(`Role:shop/seller#members_user@${BEA}`, `Role:other/reader#members_user@${BEA}`);

            await expect(service.planMember('shop', ADMIN, BEA, ['reader']).then(texts)).resolves.toStrictEqual([
                `delete Role:shop/seller#members_user@${BEA}`,
                `insert Role:shop/reader#members_user@${BEA}`,
            ]);
        });

        it('should not ask anything when nothing changes', async () => {
            answer(`Role:shop/seller#members_user@${BEA}`);

            await expect(service.planMember('shop', MANAGER, BEA, ['seller'])).resolves.toStrictEqual([]);
            expect(checkAll).not.toHaveBeenCalled();
        });

        it('should let who manages people give only what it has', async () => {
            answer();
            allow(`${ADA} use shop`);

            await expect(service.planMember('shop', MANAGER, BEA, ['reader'])).resolves.toHaveLength(1);
            await expect(service.planMember('shop', MANAGER, BEA, ['seller'])).rejects.toThrow(NotCoveredError);
            await expect(service.planMember('shop', MANAGER, BEA, ['admin'])).rejects.toThrow(NotCoveredError);
        });

        it('should not let it touch who can do more, although the profile that changes is a small one', async () => {
            answer(`Role:shop/seller#members_user@${BEA}`);
            allow(`${ADA} use shop`);
            await expect(service.planMember('shop', MANAGER, BEA, ['seller', 'reader'])).rejects.toThrow(
                NotCoveredError,
            );

            // It administrates without any of our profiles
            answer(`Role:shop/reader#members_user@${BEA}`);
            allow(`${ADA} use shop`, `${BEA} configure shop`);
            await expect(service.planMember('shop', MANAGER, BEA, [])).rejects.toThrow(NotCoveredError);
        });

        it('should leave what gives something outside for the administrators of Bia', async () => {
            answer('Application:bia#app.configure@Role:shop/reader#');

            await expect(service.planMember('shop', ADMIN, BEA, ['reader'])).rejects.toThrow(NotCoveredError);
            await expect(service.planMember('shop', BIA, BEA, ['reader'])).resolves.toHaveLength(1);
        });

        it('should not give a profile that gives nothing', async () => {
            answer();

            await expect(service.planMember('shop', ADMIN, BEA, ['ghost'])).rejects.toThrow(UnknownProfileError);
        });

        it('should always leave an administrator', async () => {
            answer(`Role:shop/admin#members_user@${ADA}`, `Role:shop/admin#members_user@${BEA}`);

            await expect(service.planMember('shop', ADMIN, ADA, ['seller'])).rejects.toThrow(LastAdministratorError);
            await expect(service.planMember('shop', ADMIN, ADA, ['admin', 'seller'])).resolves.toHaveLength(1);
            await expect(service.planMember('shop', ADMIN, BEA, [])).resolves.toHaveLength(1);
        });

        it('should only look for the account to give', async () => {
            answer(`Role:shop/seller#members_user@${BEA}`);
            identityService.get.mockRejectedValue(new Error('It does not exist'));

            await expect(service.planMember('shop', ADMIN, BEA, [])).resolves.toHaveLength(1);
            await expect(service.planMember('shop', ADMIN, BEA, ['reader'])).rejects.toThrow('It does not exist');
        });
    });

    describe('ApplicationsService planProfile', () => {
        it('should replace what it gives in the application, and nothing else', async () => {
            answer('Resource:other/x#viewers_role@Role:shop/seller#');

            await expect(
                service
                    .planProfile('shop', ADMIN, 'seller', {
                        permissions: ['manageMembers'],
                        levels: { stock: 'view', bills: 'none' },
                    })
                    .then(texts),
            ).resolves.toStrictEqual([
                'delete Application:shop#app.use@Role:shop/seller',
                'delete Resource:shop/orders#editors_role@Role:shop/seller',
                'insert Application:shop#app.manage_members@Role:shop/seller',
                'insert Resource:shop/stock#viewers_role@Role:shop/seller',
            ]);
        });

        it('should not change what is already there', async () => {
            answer();

            await expect(
                service.planProfile('shop', ADMIN, 'seller', { permissions: ['use'], levels: { orders: 'manage' } }),
            ).resolves.toStrictEqual([]);
        });

        it('should not let someone take away its own administration', async () => {
            answer(`Role:shop/admin#members_user@${ADA}`);
            const save = { permissions: ['use' as const], levels: {} };

            await expect(service.planProfile('shop', ADMIN, 'admin', save)).rejects.toThrow(LastAdministratorError);
            await expect(service.planProfile('shop', { ...ADMIN, id: BEA }, 'admin', save)).resolves.toHaveLength(2);
        });
    });

    describe('ApplicationsService planProfileDeletion', () => {
        it('should delete everything that names it', async () => {
            answer(`Role:shop/seller#members_user@${BEA}`, `Role:shop/reader#members_user@${BEA}`);

            await expect(service.planProfileDeletion('shop', ADMIN, 'seller').then(texts)).resolves.toStrictEqual([
                'delete Application:shop#app.use@Role:shop/seller',
                'delete Resource:shop/orders#editors_role@Role:shop/seller',
                `delete Role:shop/seller#members_user@${BEA}`,
            ]);
        });

        it('should keep the one that does not exist, the own one and the ones with something outside', async () => {
            answer(`Role:shop/admin#members_user@${ADA}`, 'Resource:other/x#viewers_role@Role:shop/seller#');

            await expect(service.planProfileDeletion('shop', ADMIN, 'ghost')).rejects.toThrow(UnknownProfileError);
            await expect(service.planProfileDeletion('shop', ADMIN, 'admin')).rejects.toThrow(LastAdministratorError);
            await expect(service.planProfileDeletion('shop', ADMIN, 'seller')).rejects.toThrow(NotCoveredError);
        });
    });

    it('should only write when something changes', async () => {
        await service.apply([]);
        expect(tupleService.patch).not.toHaveBeenCalled();
    });
});
