type VariantSchema = Record<string, Record<string, string>>;

export type VariantSelection<V extends VariantSchema> = {
  [K in keyof V]?: keyof V[K];
};

export interface VariantConfig<V extends VariantSchema> {
  variants: V;
  defaultVariants?: VariantSelection<V>;
}

export function createVariants<V extends VariantSchema>(base: string, config: VariantConfig<V>) {
  return (props?: VariantSelection<V>): string => {
    const parts: string[] = [base];
    const defaults = config.defaultVariants;
    for (const key in config.variants) {
      const value = props?.[key] ?? defaults?.[key];
      if (value !== undefined) {
        const cls = config.variants[key]?.[value as string];
        if (cls) parts.push(cls);
      }
    }
    return parts.join(" ");
  };
}

export type VariantProps<T> = T extends (props?: infer P) => string ? NonNullable<P> : never;
