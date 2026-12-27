const NAME = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,62}$' };

const params = (properties: Record<string, object> = {}) => ({
    type: 'object',
    properties: { application: NAME, ...properties },
    required: ['application', ...Object.keys(properties)],
    additionalProperties: false,
});

export const APPLICATION = params();
export const MEMBER = params({ identityId: { type: 'string', pattern: '^[0-9a-fA-F-]{36}$' } });
export const PROFILE = params({ profile: NAME });

export const SEARCH = {
    type: 'object',
    properties: { search: { type: 'string', minLength: 1, maxLength: 200 } },
    required: ['search'],
    additionalProperties: false,
};

export const MEMBER_SAVE = {
    type: 'object',
    properties: { profiles: { type: 'array', maxItems: 100, uniqueItems: true, items: NAME } },
    required: ['profiles'],
    additionalProperties: false,
};

export const PROFILE_SAVE = {
    type: 'object',
    properties: {
        permissions: {
            type: 'array',
            uniqueItems: true,
            items: { enum: ['use', 'configure', 'manageMembers', 'audit'] },
        },
        levels: {
            type: 'object',
            maxProperties: 100,
            propertyNames: NAME,
            additionalProperties: { enum: ['none', 'view', 'manage', 'grant'] },
        },
    },
    required: ['permissions', 'levels'],
    additionalProperties: false,
};
