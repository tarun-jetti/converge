import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import {
  requestOtpSchema,
  verifyOtpSchema,
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
} from '../schemas/auth.js';

const router = Router();

router.post(
  '/otp/request',
  validate({ body: requestOtpSchema }),
  authController.requestOtp
);

router.post(
  '/otp/verify',
  validate({ body: verifyOtpSchema }),
  authController.verifyOtp
);

router.post(
  '/register',
  validate({ body: registerSchema }),
  authController.register
);

router.post(
  '/login',
  validate({ body: loginSchema }),
  authController.login
);

router.get(
  '/me',
  requireAuth,
  authController.me
);

router.patch(
  '/profile',
  requireAuth,
  validate({ body: updateProfileSchema }),
  authController.updateProfile
);

router.patch(
  '/password',
  requireAuth,
  validate({ body: changePasswordSchema }),
  authController.changePassword
);

export default router;
