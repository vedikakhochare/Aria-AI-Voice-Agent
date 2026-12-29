# Aria — Technical Decisions

## 1. Who Is This Application For?

Aria is designed for Aura Skincare customers seeking
quick, accessible customer support through natural
voice conversations.

It also serves customer support managers through a
Voice Studio control panel, structured call records
and an analytics dashboard that helps identify
customer issues and unresolved requests.

## 2. Three Key Technical Decisions

### Decision 1: Modular Voice Processing

I selected Deepgram Nova-3 for speech recognition,
Groq for response generation and the browser's Web
Speech API for speech synthesis.

Alternative considered:
An end-to-end voice AI platform or external neural
text-to-speech service.

Reason:
A modular architecture provides greater control over
transcription, language handling, business logic and
individual component debugging. Browser-based speech
synthesis also reduces external API dependencies.

Trade-off:
Voice quality depends on the browser, and sequential
API processing can increase response latency.

### Decision 2: Deterministic Business Logic

I separated sensitive order operations from general
LLM-generated conversations using a custom
conversation state machine and backend tools.

Alternative considered:
Allowing the language model to independently manage
verification and execute order operations.

Reason:
Customer verification, cancellation eligibility and
explicit confirmation require predictable behaviour.
Backend validation prevents these operations from
depending solely on the language model's decisions.

Trade-off:
State management introduces additional development
complexity and requires careful handling of different
conversation paths.

### Decision 3: Lightweight Data Storage

I used JSON-based mock orders, in-memory backend
sessions and browser local storage for call history
and manager preferences.

Alternative considered:
A persistent database such as PostgreSQL or Firebase.

Reason:
The assessment focuses on demonstrating voice AI,
business workflows and customer support intelligence.
Lightweight storage reduces infrastructure complexity
and simplifies local setup.

Trade-off:
Backend state may be lost after a server restart or
across serverless instances. Call history is limited
to the browser in which it was recorded.

## 3. One Mistake AI Made and How I Fixed It

During development, AI-assisted conversation logic
introduced a problem in the order verification flow.

After repeated incorrect order numbers, the system
could lose the customer's original cancellation
intent. Even when the customer subsequently provided
a valid order number, Aria sometimes failed to
continue the verification process.

I identified this issue through repeated live voice
testing and examination of conversation transcripts.

To correct it, I improved:

- Spoken digit normalization.
- Credential-aware transcription.
- Conversation state preservation.
- Retry and clarification handling.
- Explicit confirmation classification.
- Backend verification and cancellation safeguards.

Ambiguous speech is now handled through clarification
rather than guessing missing credentials or assuming
customer approval.

This experience demonstrated why AI-generated code
requires practical testing, particularly when
implementing sensitive business operations.

## 4. What Would Break First With 50 Concurrent Calls?

The most likely initial bottlenecks would be external
API rate limits and response latency.

Each active call requires repeated speech recognition
and potentially language model requests. Concurrent
usage could increase processing delays or trigger
provider rate limits.

The second major limitation is in-memory session and
order storage. Multiple server instances may not
share the same conversation or order state.

Browser-based speech synthesis distributes playback
processing across customer devices, but it does not
eliminate backend API bottlenecks.

To support production-scale usage, I would introduce:

- Redis for distributed session management.
- PostgreSQL for persistent order and call records.
- Atomic database transactions for order operations.
- Streaming speech recognition and response generation.
- API rate limiting and retry management.
- Centralized monitoring and performance tracking.
- Concurrent call load testing.

The current implementation is a functional assessment
prototype, not a production-scale support platform.
Its capacity for 50 simultaneous calls has not been
load-tested.

## 5. Make It Your Own — Option A

I selected the Manager Dashboard because automated
customer support should provide business intelligence
in addition to answering customer questions.

The dashboard helps support managers monitor call
volume, resolution rates, common customer intents,
human handoffs and conversations requiring follow-up.

This feature connects conversational AI with
practical operational decision-making.
