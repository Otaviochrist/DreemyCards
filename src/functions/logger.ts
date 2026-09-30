const paint = (colorCode: string) => (message: string) => `\x1b[${colorCode}m${message}\x1b[0m`;

export const info = paint("34");
export const error = paint("31");
export const success = paint("32");
export const warning = paint("33");
export const bold = paint("1");

export function time(date: Date = new Date()): string {
    const pad = (value: number) => value.toString().padStart(2, "0");
    return `[${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}]`;
}
