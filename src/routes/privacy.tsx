import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px", fontFamily: "system-ui, sans-serif", lineHeight: 1.7 }}>
      <h1>MaamulTech Privacy Policy</h1>
      <p>Last updated: 30 December 2026</p>
      <p>
        MaamulTech is a school management system used by schools to manage students,
        staff, attendance, fees and parent communication, including WhatsApp messages
        sent by a school to its parents.
      </p>
      <h2>Information we process</h2>
      <p>
        Schools enter student, parent and staff information into MaamulTech. We process
        that information only to provide the service to the school that entered it,
        including sending school notifications such as fee reminders and attendance
        notices through WhatsApp.
      </p>
      <h2>How information is used</h2>
      <p>
        Information is not sold. It is not used for advertising. Access is limited to
        authorised users of each school and MaamulTech administrators for support and
        security.
      </p>
      <h2>WhatsApp</h2>
      <p>
        When a school sends a WhatsApp message through MaamulTech, the recipient phone
        number and message content are transmitted to Meta WhatsApp Business Platform
        for delivery. Replies received through WhatsApp are shown to the school.
      </p>
      <h2>Data retention and deletion</h2>
      <p>
        School data is retained while the school uses MaamulTech. A school or user may
        request correction or deletion of their information by contacting us.
      </p>
      <h2>Contact</h2>
      <p>Email: abdalle4443@gmail.com</p>
    </main>
  );
}
