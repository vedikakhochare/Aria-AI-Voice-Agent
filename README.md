# Aria — AI Voice Customer Support Agent

An intelligent, multilingual voice-based customer support agent built for Aura Skincare as part of the Datastraw technical assessment.

Aria enables customers to interact naturally through voice, enquire about products, track orders, request cancellations and receive assistance without navigating traditional support menus.

The application combines generative AI with deterministic backend workflows to provide conversational flexibility while maintaining business policy compliance.

---

## Project Links

- **GitHub:** https://github.com/vedikakhochare/Aria-AI-Voice-Agent
- **Live Application:** Coming soon

---

## Key Features

### 1. Real-Time Voice Interaction

- Browser-based voice calls without customer login.
- Hands-free, continuous voice conversation.
- Multilingual support for English, Hindi and Hinglish.
- Automatic conversation language detection.
- Speech-to-text using Deepgram Nova-3.
- AI-powered responses using Groq.
- Browser-based text-to-speech.
- Voice activity detection and background noise filtering.
- Barge-in support during general conversation.
- Automatic inactivity detection and graceful call termination.
- Context-aware conversation memory.
- Live conversation transcript and response latency monitoring.

### 2. Voice Studio — Manager Control Panel

The manager can customize Aria's communication behaviour through an interactive configuration panel.

| Setting | Available Options | Application |
|---|---|---|
| Speaking speed | 0.7x to 1.3x | Next response |
| Conversation tone | Friendly, Formal, Empathetic | Next response |
| Voice selection | Available browser voices | Next call |
| Language | Auto, English, Hindi, Hinglish | Next call |
| Reply length | Short, Detailed | Next call |
| Custom instructions | Up to 500 characters | Next call |

Additional capabilities:

- Audible voice previews.
- Automatic settings persistence.
- Reset to default settings.
- Input validation and safe fallback values.
- Protection against custom instructions that conflict with mandatory business policies.

Voice availability depends on the browser and operating system.

### 3. Brand Knowledge and Customer Support

Aria uses a dedicated Aura Skincare knowledge base to assist customers with:

- Product information.
- Pricing and availability.
- Shipping and delivery policies.
- Return and replacement policies.
- Order tracking.
- Order cancellation.
- Cash on delivery and payment enquiries.
- Damaged product complaints.
- Human support escalation.

The AI is instructed to remain within the scope of Aura Skincare customer support and avoid inventing products, offers, policies or completed backend actions.

### 4. Backend Tools and Business Logic

Aria uses deterministic backend functions for sensitive customer support operations.

| Tool | Purpose |
|---|---|
| `get_order_details` | Verify customer credentials and retrieve order information |
| `cancel_order` | Cancel an eligible and explicitly confirmed order |
| `transfer_to_human` | Create a simulated human support handoff |

Business operations are validated in backend code rather than relying solely on AI-generated decisions.

### 5. Context-Aware Credential Recognition

Order numbers and phone verification digits require greater transcription accuracy than ordinary conversation.

Aria implements:

- Credential-aware transcription.
- English and Hindi spoken digit normalization.
- Support for spoken and formatted order IDs.
- Validation of three-digit order numbers.
- Validation of four-digit phone verification responses.
- Longer listening windows during credential collection.
- Clarification of incomplete or ambiguous inputs.
- Conversation state preservation during recognition retries.
- Explicit confirmation before cancellation.

For example, the following inputs can be normalized to the same order ID:

- 103
- One zero three
- ORD-103
- O R D one zero three
- My order number is one zero three
- एक शून्य तीन

Incomplete credentials are not automatically guessed or completed.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, Next.js 15 |
| Backend | Next.js API Routes, Node.js |
| Programming Language | JavaScript |
| Styling | CSS Modules |
| Speech-to-Text | Deepgram Nova-3 |
| Large Language Model | Groq — GPT-OSS 20B |
| Text-to-Speech | Web Speech API |
| Audio Recording | MediaRecorder API |
| Audio Processing | Web Audio API |
| Conversation Management | Custom deterministic state machine |
| Demo Database | JSON and in-memory storage |
| Local Persistence | Browser Local Storage |
| Version Control | Git and GitHub |
| Deployment | Pending |

---

## System Architecture

```mermaid
flowchart TD
    A[Customer Microphone] --> B[Browser Audio Recorder]
    B --> C[Voice Activity and Silence Detection]
    C --> D[Transcription API]
    D --> E[Deepgram Nova-3]
    E --> F[Transcript Validation]
    F --> G[Chat API]
    G --> H[Conversation Engine]

    H --> I{Request Type}

    I -->|General Enquiry| J[Groq LLM]
    I -->|Order Operation| K[Deterministic Backend Tools]

    L[Brand Knowledge Base] --> J
    M[Manager Preferences] --> J
    M --> H

    K --> N[Mock Order Database]

    J --> O[Response]
    K --> O

    O --> P[Browser Speech Synthesis]
    P --> Q[Customer]

    O --> R[Live Transcript]
    R --> S[Structured Call History]
    S --> T[Manager Analytics Dashboard]
```

### Conversation Processing Workflow

1. The customer starts a voice call.
2. The browser requests microphone access.
3. Aria welcomes the customer using speech synthesis.
4. The microphone records the customer's speech.
5. Voice activity and silence detection determine when the customer has finished speaking.
6. Audio is sent to the server-side transcription API.
7. Deepgram converts the audio into text.
8. The transcript is validated for confidence and supported language.
9. The conversation engine identifies the request and current conversation stage.
10. General enquiries are handled through the language model.
11. Order-related operations are handled through deterministic backend functions.
12. The generated response is converted into speech.
13. Listening resumes automatically.
14. Completed calls are saved as structured records for analysis.

---

## Project Structure

```text
aria-starter/
│
├── app/
│   ├── api/
│   │   ├── chat/
│   │   │   └── route.js
│   │   ├── transcribe/
│   │   │   └── route.js
│   │   ├── health/
│   │   ├── orders/
│   │   ├── reset/
│   │   └── session/
│   │
│   ├── components/
│   │   ├── ManagerPanel.js
│   │   ├── AnalyticsDashboard.js
│   │   └── CallHistory.js
│   │
│   ├── voice-test/
│   ├── page.js
│   └── aria.module.css
│
├── lib/
│   ├── inputNormalizer.js
│   ├── conversationEngine.js
│   ├── orderService.js
│   ├── voiceSettings.js
│   ├── callHistory.js
│   └── analytics.js
│
├── data/
│   └── orders.json
│
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── DECISIONS.md
```

### Core Module Responsibilities

| Module | Responsibility |
|---|---|
| `inputNormalizer.js` | Spoken digits, credentials and confirmation classification |
| `conversationEngine.js` | Intent recognition and conversation state management |
| `orderService.js` | Customer verification, cancellation and human handoff |
| `voiceSettings.js` | Manager preferences and settings validation |
| `callHistory.js` | Structured records, summaries and transcript redaction |
| `analytics.js` | Dashboard metrics, filtering and CSV export |
| `ManagerPanel.js` | Interactive voice configuration |
| `AnalyticsDashboard.js` | Customer support intelligence and visualization |
| `CallHistory.js` | Historical call records |

---

## Installation and Setup

### Prerequisites

- Node.js 20 or later.
- npm.
- Google Chrome or another compatible browser.
- A working microphone.
- Groq API key.
- Deepgram API key.

### Step 1 — Clone the Repository

```bash
git clone https://github.com/vedikakhochare/Aria-AI-Voice-Agent.git

cd Aria-AI-Voice-Agent/aria-starter
```

### Step 2 — Install Dependencies

```bash
npm install
```

### Step 3 — Configure Environment Variables

Create a `.env.local` file inside the application directory.

```env
GROQ_API_KEY=your_groq_api_key
DEEPGRAM_API_KEY=your_deepgram_api_key
```

Refer to `.env.example` for the environment variable template.

API keys must remain server-side and must not be committed to the repository.

### Step 4 — Start the Development Server

```bash
npm run dev
```

Open the localhost URL displayed in the terminal.

### Step 5 — Production Build

```bash
npm run build
```

Start the production server:

```bash
npm run start
```

---

## API Endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/transcribe` | POST | Convert recorded audio into text |
| `/api/chat` | POST | Process customer messages and generate responses |
| `/api/orders` | GET | Retrieve fictional demo order data |
| `/api/reset` | POST | Restore the original demo database |
| `/api/session` | DELETE | Close an active backend session |
| `/api/health` | GET | Application health information |

---

## Order Verification and Cancellation

Order cancellation is implemented as a multi-stage workflow.

```mermaid
flowchart TD
    A[Customer requests cancellation] --> B[Collect order ID]
    B --> C{Valid order ID?}

    C -->|No| B
    C -->|Yes| D[Collect last four phone digits]

    D --> E{Customer verified?}

    E -->|No| F[Retry or offer human support]
    F --> B

    E -->|Yes| G{Order is Processing?}

    G -->|No| H[Explain cancellation policy]
    G -->|Yes| I[Request explicit confirmation]

    I --> J{Customer response}

    J -->|Unclear| I
    J -->|No| K[Keep order unchanged]
    J -->|Yes| L[Revalidate backend conditions]

    L --> M{All conditions satisfied?}
    M -->|Yes| N[Cancel order]
    M -->|No| O[Explain failure]

    N --> P[Update demo database]
    P --> Q[Confirm successful cancellation]
```

### Backend Safeguards

- Customer verification is required before accessing protected order details.
- Verification is associated with a specific order and session.
- Cancellation is restricted to orders in Processing status.
- Explicit customer confirmation is mandatory.
- Ambiguous confirmation does not authorize cancellation.
- Pending confirmation expires after a defined period.
- Duplicate cancellation is prevented.
- Repeated failed authentication attempts are limited.
- Order eligibility is checked again immediately before cancellation.
- Human handoff clears pending cancellation requests.

---

## Demo Order Database

The application includes six fictional orders supplied for the Datastraw assessment.

| Order ID | Product | Amount | Initial Status |
|---|---|---:|---|
| ORD-101 | Vitamin C Serum | ₹699 | Out for Delivery |
| ORD-102 | Hydrating Sunscreen SPF 50 | ₹499 | Delivered |
| ORD-103 | Green Tea Face Wash + Toner | ₹850 | Processing |
| ORD-104 | Night Repair Cream | ₹1,250 | Delivered |
| ORD-105 | Skincare Gift Box | ₹2,799 | Shipped |
| ORD-106 | Rose Toner | ₹450 | Delivered |

The testing interface displays the sample verification credentials.

Use the Reset Demo Data button to restore the original order statuses before testing.

All customer and order information is fictional and intended exclusively for demonstration.

---

## Make It Your Own — Option A: Manager Dashboard

### Why I Selected This Feature

A voice support agent should not only answer customer questions but also help businesses understand why customers contact support and where service improvements are required.

I selected the Manager Dashboard because it transforms individual customer conversations into actionable operational insights.

### Intended Users

- Customer support managers.
- Customer experience teams.
- Business operations teams.
- Support quality analysts.

### Required Dashboard Features

- Total calls handled.
- Resolution rate.
- Most common customer enquiry reasons.
- Calls requiring follow-up.

### Additional Analytics

- Average response latency.
- Average call duration.
- Human handoff rate.
- Customer verification rate.
- Backend tool success rate.
- Customer sentiment distribution.
- Language distribution.
- Resolution status distribution.
- Daily call volume.
- Average conversation turns.

### Dashboard Utilities

- Today, Last 7 Days, Last 30 Days and All Time filters.
- CSV export.
- Structured follow-up queue.
- Historical call records.
- Persistent browser-based storage.

### Business Value

The dashboard helps managers identify recurring customer issues, monitor operational performance, understand language preferences and prioritize unresolved conversations.

This creates a feedback loop between automated customer support and business decision-making.

---

## Structured Call Records

Completed calls are stored as structured records containing:

```json
{
  "call_id": "unique-call-id",
  "customer_intent": "Order cancellation",
  "order_id": "ORD-103",
  "customer_verified": true,
  "resolution_status": "Resolved",
  "tools_used": [
    "get_order_details",
    "cancel_order"
  ],
  "handed_off_to_human": false,
  "language": "English",
  "customer_sentiment": "Neutral",
  "voice_settings": {
    "speed": 1,
    "tone": "Friendly",
    "voice": "default",
    "language": "Auto",
    "reply_length": "Short"
  },
  "call_summary": "Customer requested cancellation. Order verification and cancellation were completed."
}
```

The application also records:

- Call start and end timestamps.
- Call duration.
- Average response latency.
- Conversation turns.
- Sanitized conversation transcripts.
- Backend tool execution events.
- Initial and final voice settings.
- Call termination reason.

Intent, sentiment and call summaries are generated using rule-based methods.

Resolution is recorded conservatively: a normal AI response does not automatically prove that a customer's issue was resolved.

---

## Testing Scenarios

The following scenarios are intended to validate the application.

| Scenario | Expected Behaviour |
|---|---|
| General product enquiry | Relevant product information |
| Unknown product enquiry | No invented product information |
| English conversation | English response |
| Hindi conversation | Hindi response |
| Hinglish conversation | Contextually appropriate response |
| Valid order credentials | Successful customer verification |
| Incorrect phone digits | Verification rejected |
| Incomplete order number | Request clarification |
| Spoken order number | Normalize valid spoken digits |
| Processing order cancellation | Request explicit confirmation |
| Shipped order cancellation | Reject according to policy |
| Ambiguous cancellation confirmation | Preserve state and ask again |
| Customer declines cancellation | Order remains unchanged |
| Customer confirms cancellation | Update eligible order status |
| Human support request | Create simulated handoff |
| Customer inactivity | Availability check followed by call closure |
| Manager speed adjustment | Updated speech playback speed |
| Manager tone adjustment | Updated response style where applicable |
| Custom communication instructions | Follow compatible preferences |
| Conflicting custom instructions | Mandatory backend restrictions remain enforced |
| Browser refresh | Restore saved manager settings and call history |
| Demo reset | Restore original mock orders |

### Build Validation

The application successfully completed a Next.js production build, including compilation, linting, type validation and static page generation.

Local development and production runtime testing were also performed.

The testing scenarios above describe expected behaviour and should not be interpreted as a complete automated test report.

---

## Security and Privacy

The application incorporates several safeguards appropriate for a technical demonstration.

- API keys are accessed through server-side environment variables.
- Sensitive order operations are validated in backend code.
- Customer verification is required before protected order operations.
- Cancellation requires explicit customer approval.
- Verification attempts are limited.
- Sessions and pending confirmations have expiration limits.
- Saved call transcripts redact recognized verification responses and certain sensitive text patterns.
- Manager preferences are treated as lower-priority instructions.
- CSV export includes basic spreadsheet formula injection protection.
- Microphone resources are released when calls end.

The application uses fictional customer information.

The demo database, browser storage and unauthenticated testing endpoints are not intended for handling real customer data.

---

## Technical Challenges and Improvements

During development, several issues were identified through voice interaction testing.

### Spoken Credential Recognition

Short spoken inputs such as order numbers were sometimes incorrectly transcribed or partially recognized.

Improvements included:

- Spoken digit normalization.
- Credential-aware transcription thresholds.
- Extended listening windows.
- Context-sensitive validation.
- Clarification prompts for rejected transcriptions.

### Conversation State Preservation

Repeated invalid credentials could cause the conversation to lose its original order-related intent.

The conversation engine was improved to preserve workflow state during recognition retries and ambiguous responses.

### Cancellation Confirmation

Unclear responses could interrupt the cancellation workflow.

Explicit confirmation classification and backend validation were introduced to prevent ambiguous speech from authorizing cancellation.

### Reliable Business Operations

Sensitive operations were separated from unrestricted language model generation.

The language model handles conversational responses, while deterministic backend functions enforce verification and cancellation rules.

---

## Known Limitations

This application is a functional technical assessment prototype rather than a production customer support platform.

- Browser-based speech synthesis quality and available voices vary by device.
- Speech recognition accuracy depends on microphone quality, background noise and network conditions.
- Response latency varies with speech detection, API response time and speech playback initialization.
- The under-two-second response target has not been consistently established.
- Longer credential listening windows improve recognition opportunities but increase latency.
- Barge-in is disabled during credential and confirmation prompts to reduce premature interruptions.
- General conversational barge-in does not guarantee capture of speech spoken before recording resumes.
- Human support handoff is simulated.
- Order data and backend sessions are stored in memory.
- In-memory state may not persist across server restarts or separate serverless instances.
- Call history and manager preferences are stored locally in the browser.
- Sentiment and intent classification use rule-based heuristics.
- Resolution metrics may underestimate successful general enquiries.
- Transcript redaction is heuristic and is not a comprehensive privacy guarantee.
- Language model responses may occasionally fail to follow tone, reply length or policy instructions.
- Public deployment requires additional testing of session consistency and API availability.

---

## Future Improvements

- Streaming speech recognition and response generation.
- Lower-latency voice processing.
- Neural text-to-speech integration.
- Continuous audio buffering for improved interruption handling.
- Persistent database for orders and sessions.
- Redis-based distributed session management.
- Authenticated manager access.
- Centralized call history and analytics.
- More accurate intent and sentiment classification.
- Automated integration and concurrency testing.
- Production-grade monitoring and observability.
- Integration with real customer support platforms.

---

## Assessment Information

- **Assessment:** Datastraw — Aria AI Voice Agent
- **Brand:** Aura Skincare
- **Make It Your Own:** Option A — Manager Dashboard
- **Application Type:** Multilingual AI-powered voice customer support
- **Development Status:** Functional prototype

---

## Developer

**Vedika Raju Khochare**

B.Tech — Artificial Intelligence and Data Science

Interested in artificial intelligence, generative AI, intelligent automation and practical AI-driven software development.

- Portfolio: https://vedika-ai-lyart.vercel.app/
- GitHub: https://github.com/vedikakhochare

---

Built as part of the Datastraw technical assessment.
