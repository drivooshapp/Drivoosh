import { Router } from 'express';
import { getTutorNotifications, getStudentNotifications, readStudentNotification } from '../controllers/notification.js';
import { authenticate } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/notifications', authenticate, getTutorNotifications);

router.get('/student', authenticate, getStudentNotifications);
router.put('/student/:id/read', authenticate, readStudentNotification);

export default router;