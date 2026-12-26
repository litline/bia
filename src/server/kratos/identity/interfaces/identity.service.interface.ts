import { Identity, IdentityCreate, IdentityPage, IdentityUpdate, RecoveryCode, RecoveryEmail } from '../../../../package';

import { Language } from '../../../../ssr/app/common/i18n/language.const';

import { IIdentityListRequest } from './identity-list-request.interface';

export interface IIdentityService {
    list: (request: IIdentityListRequest) => Promise<IdentityPage>;
    get: (id: string) => Promise<Identity>;
    create: (identity: IdentityCreate) => Promise<Identity>;
    update: (id: string, identity: IdentityUpdate) => Promise<Identity>;
    delete: (id: string) => Promise<void>;
    recoveryCode: (id: string) => Promise<RecoveryCode>;
    /** Nothing when the identity has no email to recover it with */
    recoveryEmail: (id: string, language: Language) => Promise<RecoveryEmail | undefined>;
}
