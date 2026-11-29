export async function sendResetCode(email, code, send = fetch) {
    const { BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME } = process.env;
    if (!BREVO_API_KEY || !BREVO_SENDER_EMAIL || !BREVO_SENDER_NAME) {
        throw new Error('Brevo configuration missing');
    }
    const response = await send('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', 'api-key': BREVO_API_KEY },
        body: JSON.stringify({
            sender: { email: BREVO_SENDER_EMAIL, name: BREVO_SENDER_NAME },
            to: [{ email }],
            subject: 'Drivoosh | איפוס סיסמה',
            htmlContent: `<div lang="he" dir="rtl" style="font-family:Arial,sans-serif">
                <h1>Drivoosh</h1><p>התקבלה בקשה לאיפוס סיסמה.</p>
                <p>קוד האימות שלך</p><p dir="ltr" style="text-align:right;font-size:24px"><strong>${code}</strong></p>
                <p>תוקף הקוד הוא 10 דקות. אם לא ביקשת איפוס, אפשר להתעלם מהודעה זו.</p>
            </div>`
        })
    });
    if (!response.ok) throw new Error(`Brevo HTTP ${response.status}`);
}
