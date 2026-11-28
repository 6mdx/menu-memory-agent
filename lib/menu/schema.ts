import { z } from "zod";

export const ALLERGENS = [
  "gluten", "dairy", "egg", "peanut", "tree_nut", "sesame", "soy", "fish", "shellfish",
] as const;
export const Allergen = z.enum(ALLERGENS);
export type Allergen = z.infer<typeof Allergen>;

export const DIETS = ["vegan", "vegetarian", "pescatarian", "none"] as const;
export const Diet = z.enum(DIETS);
export type Diet = z.infer<typeof Diet>;

export const CATEGORIES = ["starter", "main", "side", "dessert"] as const;
export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

export const MenuItem = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  nameAr: z.string().min(1),
  category: Category,
  priceSar: z.number().positive(),
  spice: z.number().int().min(0).max(3),
  diet: Diet,
  ingredients: z.array(z.string().min(1)).min(1),
  allergens: z.array(Allergen),
  tags: z.array(z.string()),
  image: z.string().regex(/^\/dishes\/[a-z0-9-]+\.(webp|jpg|png)$/).optional(),
});
export type MenuItem = z.infer<typeof MenuItem>;

export const Menu = z.array(MenuItem).superRefine((items, ctx) => {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) ctx.addIssue({ code: "custom", message: `duplicate id ${item.id}` });
    seen.add(item.id);
  }
});
