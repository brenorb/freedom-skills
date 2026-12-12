# SimpleX Chat (Hermes)

Message an existing Hermes Agent from SimpleX Chat using Hermes's native SimpleX adapter. No custom bridge is bundled. This connector covers an owner-only direct message; groups, attachments, OpenClaw, and other runtimes are outside this first version.

Paste [PROMPT.md](PROMPT.md) into an agent on the machine where Hermes and the SimpleX daemon will run. You will need a SimpleX app to accept the agent's invitation and send the first test message.

See the [Hermes SimpleX guide](https://hermesagent.com/docs/user-guide/messaging/simplex) and [SimpleX CLI documentation](https://simplex.chat/docs/cli.html). The SimpleX leg is end-to-end encrypted, but Hermes receives plaintext at the endpoint and may send it to the configured model provider. Local profiles keep state separate; they do not sandbox agent tools.
