const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { sendVerificationEmail } = require('../utils/mailer');

const signup = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        const existingUser = await User.findOne({ email });

        if (existingUser) {
            return res.status(400).json({
                message: "User already exists"
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const verificationCode = crypto.randomInt(100000, 1000000).toString();
        const verificationExpires = new Date(Date.now() + 15 * 60 * 1000);

        const newUser = new User({
            name: name,
            email: email,
            passwordHash: passwordHash,
            emailVerificationCode: verificationCode,
            emailVerificationExpires: verificationExpires
        });

        await newUser.save();

        // const accessToken = jwt.sign(
        //     {userId : newUser._id},
        //     process.env.JWT_SECRET,
        //     {expiresIn : '15m'}
        // );

        // 3. Send the email (wrapped in try/catch inside mailer.js so SMTP errors won't crash signup)
        await sendVerificationEmail(newUser.email, verificationCode);

        return res.status(200).json({
            message: "User registered successfully",
            // accessToken,
            user: {
                id: newUser._id,
                name: newUser.name,
                email: newUser.email
            }
        });
    }
    catch (error) {
        console.log(error);

        res.status(500).json({
            message: "Server Error"
        });
    }

};

const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        const user = await User.findOne({ email });

        if (!user) {
            return res.status(400).json({
                message: "Invalid email or password"
            });
        }

        const isPasswordCorrect = await bcrypt.compare(password, user.passwordHash);

        if (!isPasswordCorrect) {
            return res.status(400).json({
                message: "Invalid email or password"
            });
        }

        const accessToken = jwt.sign(
            { userId: user._id },
            process.env.JWT_SECRET,
            { expiresIn: '15m' }
        );

        const refreshToken = jwt.sign(
            {
                userId: user._id,
                tokenVersion: user.refreshTokenVersion
            },
            process.env.JWT_REFRESH_SECRET,
            { expiresIn: '7d' }
        );

        res.cookie('refreshToken', refreshToken, {
            httpOnly: true,
            secure: false,
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000
        })

        res.json({
            message: "Login Successful",
            accessToken: accessToken
        });

    }
    catch (error) {

        console.log(error);
        res.status(500).json({
            message: "Error"
        });
    }
};

const refresh = async (req, res) => {
    try {
        const refreshToken = req.cookies.refreshToken;

        if (!refreshToken) {
            return res.status(401).json({
                message: "Refresh token missing"
            });
        }

        const decoded = jwt.verify(
            refreshToken,
            process.env.JWT_REFRESH_SECRET
        );

        // console.log(decoded);

        const user = await User.findById(decoded.userId);

        if (!user) {
            return res.status(401).json({
                message: "User not found"
            });
        }

        if (user.refreshTokenVersion !== decoded.tokenVersion) {
            return res.status(401).json({
                message: "Refresh token is invalid"
            });
        }

        const accessToken = jwt.sign(
            { userId: user._id },
            process.env.JWT_SECRET,
            { expiresIn: '15m' }
        );

        res.json({
            message: "Access token renewed",
            accessToken: accessToken,
            user: {
                id: user._id,
                name: user.name,
                email: user.email
            }
        });

    }
    catch (error) {
        console.log(error);

        res.status(500).json({
            message: "Server Error"
        });
    }
};

const logout = async (req, res) => {
    try {
        const cookieOptions = {
            httpOnly: true,
            secure: false,
            sameSite: 'lax'
        };

        const refreshToken = req.cookies.refreshToken;

        if (!refreshToken) {
            return res.status(200).json({
                message: "Already logged out"
            });
        }

        const decoded = jwt.verify(
            refreshToken,
            process.env.JWT_REFRESH_SECRET
        );

        // console.log(decoded);

        const user = await User.findById(decoded.userId);

        if (!user) {
            return res.status(401).json({
                message: "User not found"
            });
        }

        if (user && user.refreshTokenVersion === decoded.tokenVersion) {
            user.refreshTokenVersion = (user.refreshTokenVersion || 0) + 1;

            await user.save();
        }

        res.clearCookie('refreshToken', cookieOptions);

        res.status(200).json({
            message: "Logout successful"
        });
    }
    catch (error) {
        console.log(error);

        res.status(500).json({
            message: "Server error"
        });
    }
};

const verifyEmail = async (req, res) => {
    try {
        const { email, code } = req.body;

        if (!email || !code) {
            return res.status(400).json({ error: "Email and verification code are required." });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user) {
            return res.status(400).json({ error: "Invalid email or verification code." });
        }

        if (user.isEmailVerified) {
            return res.status(200).json({ message: "Email is already verified." });
        }

        // Check if code matches and is not expired
        const isCodeValid = user.emailVerificationCode === String(code).trim();
        const isNotExpired =
            user.emailVerificationExpires && user.emailVerificationExpires > new Date();

        if (!isCodeValid || !isNotExpired) {
            return res.status(400).json({ error: "Invalid or expired verification code." });
        }

        // Mark verified and clear temporary fields
        user.isEmailVerified = true;
        user.emailVerificationCode = null;
        user.emailVerificationExpires = null;
        await user.save();

        return res.status(200).json({ message: "Email verified successfully." });
    } catch (err) {
        console.error("Verify email error:", err);
        return res.status(500).json({ error: "Internal server error." });
    }
}

module.exports = { signup, login, refresh, logout, verifyEmail };