## Who uses this?
Aria is mainly built for businesses that want to automate their customer support conversations. Customers can interact with Aria through voice instead of typing their queries or waiting for a support executive. I wanted to make the interaction feel more like a natural conversation,for the customers.

## Three decisions I made
### 1. Hands-free conversation instead of push-to-talk
I decided to implement continuous voice interaction with silence detection and interruption handling. Initially, a button-based approach seemed easier to implement, but I rejected it because clicking a button every time the customer wants to speak would interrupt the natural flow of conversation.
### 2. Brand-specific knowledge instead of generic AI responses
I wanted Aria to respond based on the brand's products, policies and available information rather than relying entirely on the LLM's general knowledge. I rejected unrestricted AI responses because incorrect information about products, orders or refund policies could create problems for both the customer and the business.
### 3. Transcription validation instead of accepting every input
During testing, I noticed that background noise and unclear speech sometimes resulted in incorrect transcriptions. Instead of directly passing every transcription to the LLM, I added confidence filtering, noise handling and input validation. I prioritised accuracy over responding to every detected sound.

## One thing the AI got wrong
While testing the voice interaction, I noticed that the speech recognition system repeatedly interpreted unclear audio as the word "skincare", even when I had not said it.

I caught this by comparing what I actually spoke with the transcription displayed on the interface. This made me realise that I could not blindly trust the transcription returned by the API. I worked on improving the confidence filtering and transcription validation to reduce such incorrect inputs.

## What would break first with 50 simultaneous calls?
I think the external API integrations would be the first bottleneck, particularly speech recognition, LLM responses and text-to-speech generation. Since each conversation involves multiple API requests, 50 simultaneous calls could lead to rate limits, increased response times and higher API costs.

To handle this, I would introduce separate session management, rate limiting, request queues, better error handling and monitoring. I would also perform load testing before making the application available to a larger number of users.

Currently, my focus has been on making individual conversations reliable and natural. Supporting multiple concurrent users would be the next stage of development.
