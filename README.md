# Sample pickup scheduling (n8n)

A small demo of how a veterinary lab could take in sample pickup requests from clinics. A request arrives, is validated, gets a slot on a courier route and is logged. Anything the rules cannot resolve goes to a person.

**All data is fictional.** The clinics, routes, rules and requests were invented for this demo.

![The workflow in n8n: request, rules, then booked or handed to a person](docs/workflow.png)

```mermaid
flowchart LR
    W[Pickup request<br>webhook] --> T[(Log table)]
    T --> R{Rules}
    R -->|resolved| B[Record booking] --> C[201: pickup confirmed]
    R -->|not resolved| Q[Staff review queue] --> H[202: a person will follow up]
```

**[Try it in your browser](https://troopersan.github.io/sample-pickup-demo/)** (nothing to install).

`index.html` is a browser simulation: it runs the rules code from the exported workflow with made-up requests, without n8n or a server. To preview it, run `python -m http.server 8000` and open <http://localhost:8000>.

## What goes where

A request is booked when the clinic is known and active, the fields are valid and the route has room. Each route takes two pickups per window (morning or afternoon). If the preferred window is full, the other one is used and the reply says so.

It goes to the review queue, with every reason listed, when:

- the clinic is unknown or its account is on hold
- the sample type, sample count, window or date is missing or not accepted
- the request is urgent
- the date is in the past, on a weekend or more than 14 days ahead
- it is a same-day request for the morning, or one sent at 10:00 or later
- it looks like a duplicate (same clinic, date and sample type)
- there is no capacity left on that date

The workflow has no AI step on purpose: these are fixed rules, so they are cheap to run and easy to test.

## Request and replies

```json
{
  "clinic_id": "BF-101",
  "sample_type": "blood",
  "sample_count": 3,
  "preferred_date": "YYYY-MM-DD",
  "preferred_window": "morning",
  "urgent": false,
  "notes": ""
}
```

Booked (HTTP 201):

```json
{ "reference": "PU-1", "status": "scheduled", "pickup_date": "YYYY-MM-DD", "pickup_window": "08:00-12:00", "route": "North", "note": "" }
```

Handed to a person (HTTP 202):

```json
{ "reference": "PU-2", "status": "needs_review", "reason": "Marked as urgent", "message": "A team member will follow up on this request." }
```

Demo clinics: `BF-101` and `BF-103` (North route), `BF-102` (South route), `BF-104` (account on hold). Sample types: `blood`, `urine`, `feces`, `tissue`.

## Try it

1. In n8n, import [workflow/sample-pickup.json](workflow/sample-pickup.json). It needs no credentials and is inactive. It uses n8n Data Tables and creates the table `demo_pickup_requests` if it is not there.
2. Open the workflow and choose to listen for a test event.
3. Send a request, using a weekday within the next 14 days:

```bash
curl -X POST http://localhost:5678/webhook-test/demo-sample-pickup \
  -H "Content-Type: application/json" \
  -d '{"clinic_id":"BF-101","sample_type":"blood","sample_count":3,"preferred_date":"YYYY-MM-DD","preferred_window":"morning"}'
```

## Tests

```bash
node --test
```

Node 18 or later, no dependencies. The tests take the rules code straight from the exported JSON and run it with a fixed clock: the normal path, 15 exception cases, and checks on the branch wiring and the export. They do not run n8n itself.

The workflow was also run by hand in n8n with fictional requests:

| Request | Result |
|---|---|
| Valid request, North route | Booked, morning |
| Second North clinic, same morning | Booked, morning |
| Third North request, same morning | Booked, moved to afternoon |
| Same request sent twice | Review: possible duplicate |
| Urgent request | Review: marked as urgent |
| Unknown clinic, bad sample type and count, weekend | Review: all four reasons |

## Limits of this demo

- The webhook has no authentication. A real one needs it before going live.
- Two requests arriving at the same moment could take the same last slot. A real system needs a database that locks or rejects it.
- The clinic list and rules live in the code node. A real one would keep them in a database.
- Staff would need a notification or a screen for the review queue, not just a table.
- Public holidays are not handled.

Built with [Claude Code](https://claude.com/claude-code).
