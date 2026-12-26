import { RecoveryFlow } from '@ory/kratos-client-fetch';

/**
 * Whoever opens a recovery sent from the administration does not have the cookie it was sent with: for Kratos, asking
 * for another code there is a forged request. Entering the code does work.
 */
export function withoutResend(flow: RecoveryFlow): RecoveryFlow {
    if (!flow.request_url.split('?')[0].includes('/admin/recovery/')) {
        return flow;
    }

    const nodes = flow.ui.nodes.filter(
        ({ attributes }) => !(attributes.node_type === 'input' && attributes.name === 'email'),
    );

    return { ...flow, ui: { ...flow.ui, nodes } };
}
