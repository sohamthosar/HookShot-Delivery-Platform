// utils/mailer.js
const nodemailer = require("nodemailer");

async function createTransporter() {
  // If you set SMTP credentials in .env, use them; otherwise auto-generate an Ethereal test account
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }

  const testAccount = await nodemailer.createTestAccount();
  return nodemailer.createTransport({
    host: "smtp.ethereal.email",
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
}

async function sendVerificationEmail(toEmail, code) {
  try {
    const transporter = await createTransporter();
    const info = await transporter.sendMail({
      from: '"Hookshot" <no-reply@hookshot.local>',
      to: toEmail,
      subject: "Verify your Hookshot email",
      text: `Your verification code is: ${code}. It expires in 15 minutes.`,
      html: `<p>Your verification code is: <strong>${code}</strong></p><p>It expires in 15 minutes.</p>`,
    });

    // Logs a clickable preview URL in your terminal when using Ethereal
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log("Ethereal Email Preview URL:", previewUrl);
    }
    return { sent: true };
  } catch (err) {
    // Requirement: Handle SMTP errors with try/catch so the server does not crash
    console.error("Failed to send verification email:", err.message);
    return { sent: false, error: err.message };
  }
}

module.exports = { sendVerificationEmail };
