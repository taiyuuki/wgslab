export type Keys<T extends object> = UnionToTuple<keyof T>

type UnionToCross<T> = (T extends T ? (s: () => T) => void : never) extends (
    s: infer R,
) => void
    ? R
    : never

type GetCrossLast<T> = T extends () => infer R ? R : never

export type UnionToTuple<T, Result extends Array<string> = []>
    = [T] extends [never]
        ? Result
        : [
            ...UnionToTuple<Exclude<T, GetCrossLast<UnionToCross<T>>>>,
            GetCrossLast<UnionToCross<T>>,
        ]

export function keys<T extends object>(obj: T) {
    return Object.keys(obj) as Keys<T> 
}
