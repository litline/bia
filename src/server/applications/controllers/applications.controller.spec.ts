import express from 'express';
import { AddressInfo } from 'node:net';

import { getCurrentSession } from '@mocks/auth-service.mock';
import { getOryErrorService } from '@mocks/ory-error-service.mock';

import { UnknownProfileError } from '../../access/errors/unknown-profile.error';
import { HTTPServer } from '../../crosscutting/http-server/classes/http-server.class';
import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

import { LastAdministratorError } from '../errors/last-administrator.error';
import { NotCoveredError } from '../errors/not-covered.error';

import { ApplicationsController } from './applications.controller';

const BEA = 'bbbbbbbb-0000-4000-8000-000000000000';
const TUPLE = { namespace: 'Role', object: 'shop/seller', relation: 'members_user', subjectId: BEA };

/** With Express: which params each middleware gets is part of what can be wrong */
describe('ApplicationsController', () => {
    const service = {
        actor: vi.fn(),
        members: vi.fn(),
        search: vi.fn(),
        planMember: vi.fn(),
        planProfile: vi.fn(),
        planProfileDeletion: vi.fn(),
        apply: vi.fn(),
    };
    const pass: IHTTPMiddleware = { handle: (_request, _response, next) => next() };
    let audited: unknown;
    const session: IHTTPMiddleware = {
        handle: (_request, response, next) => {
            response.locals['session'] = getCurrentSession();
            response.on('finish', () => (audited = response.locals['audit']));
            next();
        },
    };
    let base: string;
    let stop: () => void;

    const as = (rights: object) =>
        service.actor.mockResolvedValue({ id: 'ada', everything: false, admin: false, members: false, ...rights });
    const call = async (method: string, path: string, body?: object) => {
        const response = await fetch(`${base}/api/applications/${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            body: body && JSON.stringify(body),
        });

        return { status: response.status, body: await response.json().catch(() => undefined) };
    };

    beforeAll(async () => {
        const http = new HTTPServer(0);
        http.controller.add(
            new ApplicationsController(pass, session, service, { ketoApplication: 'bia' }, getOryErrorService()),
        );
        const server = express().use(http.app).listen(0);
        await new Promise((resolve) => server.once('listening', resolve));
        base = `http://localhost:${(server.address() as AddressInfo).port}`;
        stop = () => server.close();
    });
    afterAll(() => stop());
    beforeEach(() => Object.values(service).forEach((mock) => mock.mockReset()));

    it('should let who manages its people see them, search and change them', async () => {
        as({ members: true });
        service.members.mockResolvedValue([{ id: BEA, profiles: ['seller'] }]);
        service.search.mockResolvedValue([{ id: BEA }]);
        service.planMember.mockResolvedValue([{ action: 'insert', tuple: TUPLE }]);

        await expect(call('GET', 'shop/members')).resolves.toMatchObject({ body: [{ id: BEA }] });
        await expect(call('GET', 'shop/identities?search=be')).resolves.toMatchObject({ body: [{ id: BEA }] });
        await expect(call('PUT', `shop/members/${BEA}`, { profiles: ['seller'] })).resolves.toMatchObject({
            status: 204,
        });
        expect(service.actor).toHaveBeenCalledWith('shop', getCurrentSession().identity.id);
        expect(service.planMember).toHaveBeenCalledWith('shop', expect.objectContaining({ id: 'ada' }), BEA, [
            'seller',
        ]);
        expect(service.apply).toHaveBeenCalledWith([{ action: 'insert', tuple: TUPLE }]);
        expect(audited).toMatchObject([{ action: 'tuple.create', tuple_object: 'shop/seller' }]);
    });

    it('should leave the profiles for its administrators', async () => {
        as({ members: true });
        const save = { permissions: ['use'], levels: { orders: 'view' } };

        await expect(call('PUT', 'shop/profiles/seller', save)).resolves.toMatchObject({ status: 403 });
        await expect(call('DELETE', 'shop/profiles/seller')).resolves.toMatchObject({ status: 403 });

        as({ members: true, admin: true });
        service.planProfile.mockResolvedValue([]);
        service.planProfileDeletion.mockResolvedValue([{ action: 'delete', tuple: TUPLE }]);

        await expect(call('PUT', 'shop/profiles/seller', save)).resolves.toMatchObject({ status: 204 });
        expect(service.planProfile).toHaveBeenCalledWith('shop', expect.anything(), 'seller', save);
        await expect(call('DELETE', 'shop/profiles/seller')).resolves.toMatchObject({ status: 204 });
        expect(audited).toMatchObject([{ action: 'tuple.delete' }]);
    });

    it('should let nobody else in, nor to the accesses of Bia', async () => {
        as({});
        await expect(call('GET', 'shop/members')).resolves.toMatchObject({ status: 403 });

        as({ everything: true, admin: true, members: true });
        await expect(call('GET', 'bia/members')).resolves.toMatchObject({ status: 403 });
        expect(service.members).not.toHaveBeenCalled();

        service.actor.mockRejectedValue(new Error('Keto is down'));
        await expect(call('GET', 'shop/members')).resolves.toMatchObject({ status: 500 });
    });

    it.each([
        ['GET', 'Shop/members'],
        ['GET', 'shop/identities'],
        ['PUT', 'shop/members/bea', { profiles: [] }],
        ['PUT', `shop/members/${BEA}`, { profiles: ['../bia'] }],
        ['PUT', 'shop/profiles/seller', { permissions: ['everything'], levels: {} }],
        ['PUT', 'shop/profiles/seller', { permissions: [], levels: { 'a/b': 'view' } }],
        ['PUT', 'shop/profiles/seller', { permissions: [], levels: { orders: 'none' } }],
    ])('should reject %s %s', async (method, path, body?: object) => {
        as({ admin: true, members: true });

        await expect(call(method, path, body)).resolves.toMatchObject({ status: 400 });
        expect(service.apply).not.toHaveBeenCalled();
    });

    it.each([
        [400, new UnknownProfileError('ghost')],
        [403, new NotCoveredError()],
        [409, new LastAdministratorError()],
        [500, new Error('Keto is down')],
    ])('should answer %i', async (status, error) => {
        as({ members: true });
        service.planMember.mockRejectedValue(error);

        await expect(call('PUT', `shop/members/${BEA}`, { profiles: [] })).resolves.toMatchObject({ status });
        expect(service.apply).not.toHaveBeenCalled();
    });
});
