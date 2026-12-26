import { RecoveryFlow } from '@ory/kratos-client-fetch';

import { getKratosFlow } from '@mocks/ory.mock';

import { withoutResend } from './without-resend.function';

describe('withoutResend', () => {
    const getFlow = (request_url: string) => {
        const nodes = ['code', 'email'].map((name) => ({ attributes: { node_type: 'input', name } })) as never;

        return { ...getKratosFlow({ nodes }), request_url } as unknown as RecoveryFlow;
    };
    const names = ({ ui }: RecoveryFlow) => ui.nodes.map(({ attributes }) => (attributes as { name: string }).name);

    it('should keep the flow a user started', () => {
        const flow = getFlow('https://kratos/self-service/recovery/browser?return_to=/admin/recovery/');

        expect(names(withoutResend(flow))).toStrictEqual(['code', 'email']);
    });

    it('should not offer another code when the administration started it', () => {
        const flow = getFlow('http://kratos-admin/admin/recovery/code');

        expect(names(withoutResend(flow))).toStrictEqual(['code']);
    });
});
