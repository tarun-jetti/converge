import {z} from "zod";
export const registerSchema = z.object({
    name: z.string().trim().min(2, { message: "Name must be at least 2 characters long" }).max(80, { message: "Name must not exceed 80 characters" }),
    email: z.string().trim().toLowerCase().email({ message: "Please provide a valid email address" }),
    password: z.string().min(8, { message: "Password must be at least 8 characters long" }).max(50, { message: "Password must not exceed 50 characters" })
});
export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email({ message: 'Please provide a valid email address' }),
  password: z
    .string()
    .min(1, { message: 'Password is required' }),
});
export type RegisterInput =z.infer< typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
