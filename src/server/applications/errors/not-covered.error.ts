export class NotCoveredError extends Error {
    constructor() {
        super('It includes permissions you do not have.');
    }
}
