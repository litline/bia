import { IHTTPController } from '../../crosscutting/http-server/interfaces';

import { IApplicationActor, IApplicationsService } from './applications.service.interface';

export type IApplicationsController = IHTTPController;
export { IApplicationActor, IApplicationsService };
