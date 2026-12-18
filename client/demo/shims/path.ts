export const resolve = (...p: string[]) => p.join("/");
export const dirname = (p: string) => p.split("/").slice(0, -1).join("/");
export default { resolve, dirname };
