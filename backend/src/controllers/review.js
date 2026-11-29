import { findActiveTutor } from '../utils/activeTutor.js';
import { Review, Tutor, User } from '../models/index.js';



export const addReview = async (req, res) => {
    try {
        const { tutorId, content, rating } = req.body;
        const studentId = req.user.id;

        if (req.user.role !== 'student') return res.sendStatus(403);
        if (typeof tutorId !== 'string' || typeof content !== 'string' || !content.trim() ||
            content.length > 2000 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ message: "כל השדות חובה" });
        }

        const result = await Review.sequelize.transaction(async transaction => {
            const student = await User.findByPk(studentId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!student || student.accountDeletedAt || student.myTutor !== tutorId) return { status: 403 };
            if (!await findActiveTutor(tutorId, transaction)) return { status: 404 };
            if (await Review.findOne({ where: { studentId, tutorId }, transaction })) return { status: 409 };
            const review = await Review.create({ studentId, tutorId, content, rating }, { transaction });
            return { status: 201, review };
        });
        if (!result.review) return res.sendStatus(result.status);
        const newReview = result.review;

        const reviewWithData = await Review.findByPk(newReview.id, {
            include: [{
                model: User,
                as: 'reviewer',
                attributes: ['firstName', 'lastName', 'profileImage']
            }]
        });

        res.status(201).json(reviewWithData);

    } catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") return res.sendStatus(409);
        res.status(500).json({ message: "שגיאה בהוספת ההמלצה" });
    }
};


export const deleteReviewContent = async (req, res) => {
    try {
        const { reviewId } = req.params;
        const tutorId = req.user.tutorId;

        if (req.user.role !== "tutor" || !tutorId) return res.sendStatus(403);
        const review = await Review.findOne({
            where: { id: reviewId, tutorId },
            include: [{
                model: Tutor,
                as: 'tutor'
            }]
        });

        if (!review) {
            return res.status(404).json({ message: "ההמלצה לא נמצאה" });
        }

        review.content = "";
        await review.save();

        res.status(200).json({ message: "תוכן ההמלצה נמחק בהצלחה", review });
    } catch (error) {
        console.log("error", error);
        res.status(500).json({ message: "שגיאה במחיקת ההמלצה" });
    }
};


export const getTutorReviews = async (req, res) => {
    try {
        const tutorId = req.params.tutorId ?? req.user.tutorId;
        if (!tutorId) return res.sendStatus(403);

        const tutorExists = await findActiveTutor(tutorId);
        if (!tutorExists) {
            return res.status(404).json({ message: "מורה לא נמצא" });
        }

        const reviews = await Review.findAll({
            where: { tutorId },
            include: [{
                model: User,
                as: 'reviewer',
                attributes: ['firstName', 'lastName', 'profileImage']
            }],
            order: [['createdAt', 'DESC']]
        });

        res.status(200).json(reviews);

    } catch (error) {
        console.error("Error fetching reviews:", error);
        res.status(500).json({ message: "שגיאה בשליפת ההמלצות" });
    }
};