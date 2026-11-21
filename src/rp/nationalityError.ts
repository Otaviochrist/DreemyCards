export class NationalityError extends Error {
    constructor(
        message: string,
        readonly chooseAgain = false,
    ) {
        super(message);
    }
}
