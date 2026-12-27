export class LastAdministratorError extends Error {
    constructor() {
        super('You would stop being an administrator of the application. Another one has to do it.');
    }
}
