import { AccessIdentity, Identity } from '../../../package';

/** Only what is needed to recognise someone */
export function toAccessIdentity({ id, traits }: Pick<Identity, 'id' | 'traits'>): AccessIdentity {
    const name = traits['email'] ?? traits['username'];

    return { id, name: typeof name === 'string' ? name : undefined };
}
