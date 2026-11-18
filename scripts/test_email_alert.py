import os
import sys
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from dotenv import load_dotenv

load_dotenv()

def test_smtp():
    email_to = os.getenv("ALERT_EMAIL_TO")
    smtp_host = os.getenv("SMTP_HOST")
    smtp_port = int(os.getenv("SMTP_PORT", 587))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_pass = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("ALERT_EMAIL_FROM", smtp_user or "alerts@leads.internal")

    print("=" * 60)
    print("   TESTING SMTP EMAIL CONFIGURATION")
    print("=" * 60)
    print(f"SMTP Host:     {smtp_host}")
    print(f"SMTP Port:     {smtp_port}")
    print(f"SMTP User:     {smtp_user}")
    print(f"Recipient:     {email_to}")
    print(f"From Address:  {sender}")
    print("=" * 60)

    if not email_to or not smtp_host:
        print("\n[ERROR] ALERT_EMAIL_TO or SMTP_HOST missing in .env!")
        print("Please configure ALERT_EMAIL_TO and SMTP_HOST first.\n")
        sys.exit(1)

    msg = MIMEMultipart()
    msg["Subject"] = "🧪 [TEST] Australian Leads Pipeline SMTP Alert"
    msg["From"] = sender
    msg["To"] = email_to

    body = (
        "Hello!\n\n"
        "This is a test notification from your Australian Small Business Lead Engine.\n"
        "If you are reading this email, your SMTP configuration is 100% working!\n\n"
        "You will receive an alert here whenever your Serper API free credits run out.\n\n"
        "- Australian Lead Generation Pipeline"
    )
    msg.attach(MIMEText(body, "plain"))

    try:
        print("\nConnecting to SMTP server...")
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=12) as server:
                if smtp_user and smtp_pass:
                    print("Authenticating...")
                    server.login(smtp_user, smtp_pass)
                print("Sending test email...")
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=12) as server:
                print("Starting TLS encryption...")
                server.starttls()
                if smtp_user and smtp_pass:
                    print("Authenticating...")
                    server.login(smtp_user, smtp_pass)
                print("Sending test email...")
                server.send_message(msg)

        print("\n[SUCCESS] Test email sent successfully! Check your inbox.\n")
    except Exception as e:
        print(f"\n[FAILED] SMTP error: {e}\n")
        sys.exit(1)

if __name__ == "__main__":
    test_smtp()
