import { inject, injectable } from 'inversify';

import { FrontendApi, IdentityApi, InitOverrideFunction } from '@ory/kratos-client-fetch';

import { IdentityCreate, IdentityUpdate } from '../../../../package';

import { Language } from '../../../../ssr/app/common/i18n/language.const';
import { KratosTokens } from '../../kratos.tokens';
import { nextPageToken } from '../../../crosscutting/ory/functions/next-page-token.function';

import { toIdentity } from '../functions/to-identity.function';
import { IIdentityListRequest, IIdentityService } from '../interfaces';

const PAGE_SIZE = 25;

/** Without it Kratos answers like to a browser, with redirects */
const asJson: InitOverrideFunction = async ({ init }) => ({
    headers: { ...init.headers, Accept: 'application/json' },
});

@injectable()
export class IdentityService implements IIdentityService {
    constructor(
        @inject(KratosTokens.IdentityApi) private readonly identityApi: IdentityApi,
        @inject(KratosTokens.FrontendApi) private readonly frontendApi: FrontendApi,
    ) {}

    public async list({ search, ids, pageToken }: IIdentityListRequest) {
        if (ids) {
            // Who some ids are: Hydra and Keto only know the id of an identity
            const identities = await this.identityApi.listIdentities({ ids: [ids].flat(), pageSize: 100 });

            return { data: identities.map(toIdentity) };
        }

        const response = await this.identityApi.listIdentitiesRaw({
            pageSize: PAGE_SIZE,
            pageToken,
            previewCredentialsIdentifierSimilar: search || undefined,
        });
        const identities = await response.value();

        return { data: identities.map(toIdentity), nextPageToken: nextPageToken(response.raw) };
    }

    public async get(id: string) {
        return toIdentity(await this.identityApi.getIdentity({ id }));
    }

    public async create({ schemaId, traits }: IdentityCreate) {
        const identity = await this.identityApi.createIdentity({
            createIdentityBody: { schema_id: schemaId, traits },
        });

        return toIdentity(identity);
    }

    public async update(id: string, { traits, state }: IdentityUpdate) {
        // Patch instead of put: a put without them would erase metadata and credentials config
        const identity = await this.identityApi.patchIdentity({
            id,
            jsonPatch: [
                { op: 'replace', path: '/traits', value: traits },
                { op: 'replace', path: '/state', value: state },
            ],
        });

        return toIdentity(identity);
    }

    public async delete(id: string) {
        await this.identityApi.deleteIdentity({ id });
    }

    public async recoveryCode(id: string) {
        const recovery = await this.identityApi.createRecoveryCodeForIdentity({
            createRecoveryCodeForIdentityBody: { identity_id: id },
        });

        return {
            code: recovery.recovery_code,
            link: recovery.recovery_link,
            expiresAt: recovery.expires_at?.toISOString(),
        };
    }

    /** Cookie and token of a form of Kratos: it only sends emails to who brings both */
    private async csrf() {
        const response = await this.frontendApi.createBrowserRecoveryFlowRaw({}, asJson);
        const { ui } = await response.value();
        const attributes = ui.nodes
            .map((node) => node.attributes)
            .find((item) => item.node_type === 'input' && item.name === 'csrf_token');

        return {
            cookie: response.raw.headers
                .getSetCookie()
                .map((cookie) => cookie.split(';')[0])
                .join('; '),
            token: attributes?.node_type === 'input' ? (attributes.value as string) : undefined,
        };
    }

    /**
     * The administration of Kratos creates codes but does not send them. Its flow, unlike the one of a user, opens in
     * any browser: asking there for another code sends it by email, and the first one stops working.
     */
    public async recoveryEmail(id: string, language: Language) {
        const { recovery_addresses } = await this.identityApi.getIdentity({ id });
        const email = recovery_addresses?.find(({ via }) => via === 'email')?.value;

        if (!email) {
            return undefined;
        }

        const { link } = await this.recoveryCode(id);
        const flow = new URL(link).searchParams.get('flow') as string;
        const { cookie, token } = await this.csrf();

        await this.frontendApi.updateRecoveryFlow(
            {
                flow,
                cookie,
                updateRecoveryFlowBody: {
                    method: 'code',
                    email,
                    csrf_token: token,
                    // For the template of the email, which does not know the flow (docs/deploy.md)
                    transient_payload: { flow, lang: language },
                },
            },
            asJson,
        );

        return { email };
    }
}
