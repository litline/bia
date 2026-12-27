import { ContainerModule } from 'inversify';

import { ApplicationsTokens } from './applications.tokens';
import { ApplicationsController } from './controllers/applications.controller';
import { IApplicationsController, IApplicationsService } from './interfaces';
import { ApplicationsService } from './services/applications.service';

const applicationsModule = new ContainerModule(({ bind }) => {
    bind<IApplicationsService>(ApplicationsTokens.IApplicationsService).to(ApplicationsService);
    bind<IApplicationsController>(ApplicationsTokens.IApplicationsController).to(ApplicationsController);
});

export { applicationsModule, ApplicationsTokens, IApplicationsController };
