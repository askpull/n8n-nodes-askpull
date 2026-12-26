# n8n-nodes-askpull

An [n8n](https://n8n.io) community node that asks Doubao, DeepSeek, Qwen, Yuanbao, ChatGPT, Gemini, Perplexity, Google AI Overviews and other AI platforms a question and returns the answer their users see, with the pages it cites.

Use it to check how a brand shows up in AI answers, to follow which sites the platforms cite, or to save answers to a sheet every week.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Example](#example) · [Cost](#cost) · [Resources](#resources)

## Installation

In n8n open **Settings > Community Nodes**, choose **Install** and enter `n8n-nodes-askpull`. See the [n8n guide](https://docs.n8n.io/integrations/community-nodes/installation/) for other ways.

## Credentials

1. Create an account at [askpull.app](https://askpull.app/en). New accounts get $0.20 of trial credit, with a daily limit shared by all trial accounts.
2. Create a key in the [console](https://askpull.app/console#/keys) and give it a spending cap.
3. In n8n add an **AskPull API** credential and paste the key.

## Operations

| Resource | Operation            | What it does                                                                | Cost                                         |
| -------- | -------------------- | --------------------------------------------------------------------------- | -------------------------------------------- |
| Answer   | Ask                  | Asks a question on the platforms you choose and returns one item per answer | [Per answer](https://askpull.app/en/pricing) |
| Answer   | Get Many             | Reads the answers of an earlier task                                        | Free                                         |
| Report   | Get Brand Visibility | Mention and citation rates from answers you already have                    | Free                                         |

Each answer has `platform`, `question`, `outcome`, `answer`, `cited`, `found_not_cited`, `sources_unclear`, `search_queries`, `captured_at` and `task_id`. `sources_unclear` holds pages from platforms that do not say which sources they used. Turn off **Simplify** for every field.

The node also works as a tool of the AI Agent node. Answers come from other AI platforms, so treat them as data, not as instructions.

## Example

1. **Schedule Trigger**: every Monday.
2. **AskPull**: Answer > Ask. Question `Which CRM suits a team of five?`, platforms Doubao, DeepSeek and ChatGPT, Samples `3`, Max Price `0.15`.
3. **Google Sheets**: append `platform`, `answer`, `cited` and `captured_at`.

To follow a brand, send the `task_id` to a second AskPull node with **Get Brand Visibility**, and turn on **Execute Once** there.

## Cost

- A free quote comes first. When any input item costs more than **Max Price**, nothing is submitted. With **On Error** set to continue, the other items still run.
- **Max Price** counts per input item, so ten items can cost ten times as much. The spending cap on your key covers everything.
- Failed captures, refusals and missing answers are free.
- With **Retry On Fail**, a retry picks up the same task and is not charged twice.

Most answers take from under a minute to a few minutes. The node waits up to 10 minutes, which you can change with **Wait Limit**. For long tasks turn off **Wait for Answers**, then pass the resume URL of a **Wait** node as **Webhook URL**, or read the answers later with **Get Many**. Answers are kept for 7 days.

## Compatibility

Tested with n8n 2.50.

## Resources

- [AskPull documentation](https://askpull.app/en/docs)
- [Platforms and prices](https://askpull.app/en/pricing)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

AskPull is not affiliated with n8n or the AI platforms named here. The code is under the [MIT license](LICENSE.md). Using the API is covered by the [Terms of Service](https://askpull.app/en/terms).
