import { ContainerModule } from 'inversify';

import {
    IIdentitiesController,
    IIdentityController,
    IIdentityRecoveryCodeController,
    IIdentityRecoveryEmailController,
    IIdentityService,
    IIdentitySessionsController,
} from './interfaces';

import { IdentityTokens } from './identity.tokens';

import {
    IdentitiesController,
    IdentityController,
    IdentityRecoveryCodeController,
    IdentityRecoveryEmailController,
    IdentitySessionsController,
} from './controllers';
import { IdentityService } from './services/identity.service';

const identityModule = new ContainerModule(({ bind }) => {
    bind<IIdentityService>(IdentityTokens.IIdentityService).to(IdentityService);
    bind<IIdentitiesController>(IdentityTokens.IIdentitiesController).to(IdentitiesController);
    bind<IIdentityController>(IdentityTokens.IIdentityController).to(IdentityController);
    bind<IIdentityRecoveryCodeController>(IdentityTokens.IIdentityRecoveryCodeController).to(
        IdentityRecoveryCodeController,
    );
    bind<IIdentityRecoveryEmailController>(IdentityTokens.IIdentityRecoveryEmailController).to(
        IdentityRecoveryEmailController,
    );
    bind<IIdentitySessionsController>(IdentityTokens.IIdentitySessionsController).to(IdentitySessionsController);
});

export { identityModule, IdentityTokens, IIdentitiesController };
