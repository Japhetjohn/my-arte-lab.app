import { z } from 'zod';

// Login schema
export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional(),
});

export type LoginFormData = z.infer<typeof loginSchema>;

// Streamlined mobile-first sign up schema
export const signUpSchema = z.object({
  firstName: z.string().trim().min(2, 'First name must be at least 2 characters'),
  lastName: z.string().trim().min(2, 'Last name must be at least 2 characters'),
  email: z.string().trim().email('Please enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])/,
      'Password must contain at least one uppercase and one lowercase letter'
    ),
  role: z.enum(['client', 'creator']),
  category: z.string().optional(),
}).refine(
  (data) => {
    if (data.role === 'creator') {
      return !!data.category && data.category.length > 0;
    }
    return true;
  },
  {
    message: 'Please select a primary creative category',
    path: ['category'],
  }
);

export type SignUpFormData = z.infer<typeof signUpSchema>;

// Forgot password schema
export const forgotPasswordSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>;

// Reset password schema
export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])/,
        'Password must contain at least one uppercase and one lowercase letter'
      ),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ResetPasswordFormData = z.infer<typeof resetPasswordSchema>;

// Creator categories - MUST match backend CREATOR_CATEGORIES in utils/constants.js
export const CREATOR_CATEGORIES = [
  { id: 'photography', name: 'Photography', icon: 'Camera' },
  { id: 'videography', name: 'Videography & Video Editing', icon: 'Video' },
  { id: 'graphic_design', name: 'Graphic Design', icon: 'Palette' },
  { id: 'ui_ux_design', name: 'UI/UX Design', icon: 'Layout' },
  { id: 'content_creation', name: 'Content Creation', icon: 'Zap' },
  { id: 'ugc_creators', name: 'UGC Creators', icon: 'Users' },
  { id: 'creative_direction', name: 'Creative Direction', icon: 'Compass' },
  { id: 'motion_graphics', name: 'Motion Graphics & Animation', icon: 'Activity' },
  { id: 'crafts_handmade', name: 'Crafts & Handmade Arts', icon: 'Scissors' },
  { id: 'other', name: 'Others', icon: 'Briefcase' },
] as const;
