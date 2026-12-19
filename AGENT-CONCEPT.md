# Loopy dashboard flow

See [the idea behind Spark and Kin](AGENT-VISION.md) for the long-term product vision.

Creators and brands start on Overview. They can type a goal or open the chat with a suggested prompt.

- **Creators use Spark.** Draft hooks, scripts and captions, ask for feedback, or combine both in one conversation. Create and Coach fill in starter prompts. Review draft fields in the project editor before saving, or use coaching to plan the next experiment.
- **Brands use Kin.** Draft a campaign, explain creator fit using opted-in profiles, and review and send an invitation in Campaigns. Draft detailed guidance from an accepted agreement. Campaigns also holds terms, submissions and approvals.

## Conversation

The server assigns each account its agent from its role. Each request makes one model call with the user’s preferences, authorized attachments and recent relevant turns. A creator can continue an earlier Cue reply in Spark. Loopy retains the original message, attribution and attachments.

Workspace permissions continue to govern discovery, invitations, agreements and submissions. Generated text can fill editable fields. Users save drafts, send invitations and share guidance explicitly.

## Loops for Spark and Kin

The [Superlinear discussion](https://www.listennotes.com/podcasts/superlinear/how-to-build-ai-agents-like-H1fFl5s0XrO/transcript/) covers memory and scheduling around 07:21, isolation around 26:27, reusable skills around 28:36 and a personal assistant demo around 47:01. Loopy uses its own Node runtime and limits the agents to workspace data. Each user has private records and preferences in a shared SQLite database. There is no shell, remote computer, third-party inbox or general browser tool.

Open either agent and choose **Loops**. Try **Hook workout**, edit the instructions to describe your niche, choose **On demand**, save and select **Run now**. Or choose **Save as loop** under a reply to reuse its request and attachments. Include any important details from earlier turns in the instructions.

1. The browser sends a name, agent, prompt, record IDs and trigger to the authenticated Loops API. Daily and weekly schedules use the browser's time zone at creation. Event loops read each newly saved project for creators or newly created campaign for brands.
2. SQLite triggers enqueue record IDs in the same transaction as a save. Multiple pending saves of one record merge. The Node server checks every 15 seconds, folds missed periods into one run and commits the run and queue change together. Busy accounts and full quotas wait. Pausing clears pending events and leaves active work alone.
3. Each run checks ownership again, reads current preferences and selected records, and gives Kin current public candidates. Automatic runs omit chat history. A second model call checks the proposed reply. It cannot edit or approve anything. Both calls share a timeout and count together as one run. Review failure preserves the draft.
4. Open chat for results or select the last run in Loops. Review before saving or sending. Delete a loop to stop future work. Past replies stay in the account timeline and export. Account deletion cascades to loops and events.

Run one persistent server with the AI service available. Closing the browser is fine. A stopped server cannot execute tasks. A restart marks unfinished replies failed for manual retry. For a larger pilot, add worker leases, per-provider budgets, and notifications before scaling beyond one process. Any future agent with file or browser access would need a separate sandbox per account.
