import express from "express";
import {
    register, login, forgotPassword, resetPassword, deleteAccount, googleLogin, googleRegister, googleLink,
} from "../controllers/auth.js";
import { authenticate } from "../middleware/authMiddleware.js";


const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/google/login", googleLogin);
router.post("/google/register", googleRegister);
router.post("/google/link", authenticate, googleLink);
router.post('/forgotPassword', forgotPassword);
router.post('/resetPassword', resetPassword);
router.delete("/deleteAccount", authenticate, deleteAccount);

export default router;