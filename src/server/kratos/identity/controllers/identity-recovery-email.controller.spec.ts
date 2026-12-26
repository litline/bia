import { getIdentityService } from '@mocks/identity-service.mock';
import { getOryErrorService } from '@mocks/ory-error-service.mock';
import { getOryError } from '@mocks/ory.mock';
import { getRequest } from '@mocks/request.mock';
import { getResponse } from '@mocks/response.mock';

import { IdentityRecoveryEmailController } from './identity-recovery-email.controller';

describe('IdentityRecoveryEmailController', () => {
    const identityService = getIdentityService();
    const controller = new IdentityRecoveryEmailController(identityService, getOryErrorService());
    const request = getRequest({ params: { identityId: 'user' }, headers: { 'accept-language': 'en-GB' } });

    describe('IdentityRecoveryEmailController routes', () => {
        it('should be only for administrators', () => {
            expect(controller.routes.every(({ permission }) => !permission)).toBe(true);
        });
    });

    describe('IdentityRecoveryEmailController create', () => {
        it('should answer 404 when the identity does not exist', async () => {
            const response = getResponse();
            identityService.recoveryEmail.mockRejectedValue(getOryError(404));

            await controller.create(request, response);

            expect(response.status).toHaveBeenCalledWith(404);
        });

        it('should answer 400 when the identity has no email', async () => {
            const response = getResponse();
            identityService.recoveryEmail.mockResolvedValue(undefined);

            await controller.create(request, response);

            expect(response.status).toHaveBeenCalledWith(400);
        });

        it('should send it in the language of who asks for it', async () => {
            const response = getResponse();
            identityService.recoveryEmail.mockResolvedValue({ email: 'ada@example.com' });

            await controller.create(request, response);

            expect(identityService.recoveryEmail).toHaveBeenCalledWith('user', 'en');
            expect(response.status).toHaveBeenCalledWith(201);
            expect(response.send).toHaveBeenCalledWith({ email: 'ada@example.com' });
        });
    });
});
