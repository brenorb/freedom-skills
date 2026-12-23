# Can the process be part of the reward?

Use this note only for a requested retrospective, evaluation design or discussion of training. Riff is a prompting skill. It neither trains a model nor collects events.

## The question

Did an assistant move help the maker discover an intention they wanted to pursue? Did the assistant make it possible to act on that intention? Did the maker enjoy doing so? These are different questions. The same person may want full delegation for tomorrow's export and a collaborator for today's first cut.

### A possible unit of data

With separate permission for recording and for training use, sample a **decision and its immediate consequences**. Keep only the smallest approved excerpt or a redacted description. Include the task mode and constraints, what the maker had already decided, the assistant move and visible alternatives, the maker's change or refusal, and what the assistant did with it. Preserve the parent when a branch matters. Respect deletion and retention choices. Don't infer the maker's inner state. Missing feedback stays unknown.

Imagine two sessions with the same observable event, “the maker deleted the narration.”

| What a replay reveals | First session | Second session |
| --- | --- | --- |
| Prior intention | Make a narrated short. | Make a silent short. |
| What the assistant offered | A line over a long pause. | A voice despite a request for silence. |
| Maker's account | “Hearing it made me want the whole thing silent.” | “I had to remove it again.” |
| Next response | Recut the next transition around the pause. | Put a voice back in the next scene. |
| Interpretation | A reported discovery carried forward. | Repair followed by a repeated failure. |
| Enjoyment | Unknown unless reported. | Unknown unless reported. |

For an optional retrospective, replay the moment and ask what changed, if anything, and whether it was welcome. Ask about enjoyment separately. Allow “nothing,” “both,” “I wanted it done,” or “I'd rather skip this.” The learning signal can survive rejection of the entire proposed artifact. A quietly accepted answer can also be exactly right.

### A first experiment

Before training, compare matched tasks with the same model, interface and time budget. Counterbalance the order across different seeds. Compare a polished proposal with a version that offers a concrete, editable moment. Separately compare a bare adjective, the same word plus a specific operation, and the operation alone. Keep the other instructions fixed in each comparison. Avoid showing the same person the same seed repeatedly.

Decide the success criterion before looking. For exploratory sessions, prefer the approach only if makers report greater enjoyment and more influence over direction without materially more repair or worse work. Define acceptable differences with the makers before a scored study. Have independent reviewers assess artifacts blind to condition. Also run tasks where the maker explicitly wants completion. Penalize unnecessary interruption there. Treat a solo pilot as evidence about one person's workflow.

If a signal replicates, compare assistant continuations from a shared decision point with maker feedback after trying each. Model the preference conditional on the intended degree of delegation. Include the ending and any avoidable repair cost. Hold out entire makers and projects for a generalization test. Keep rejected proposals that inspired a turn and easy completions that required no edits. Raw duration, edit volume, repeated questions and branch counts are easy to inflate. A model can force participation by withholding quality.

A benefit here would establish that changing the interaction can help. To isolate post-training, compare matched checkpoints under the same interaction conditions, varying the training objective while holding the rest fixed. A prompt experiment alone cannot identify the cause of fatigue.

## Evidence and limits

Primary sources checked 22 December 2026.

- [Chatterjee et al., POSIX, EMNLP Findings 2024](https://aclanthology.org/2024.findings-emnlp.852/) measured shifts in response likelihood under prompt variations. This supports sensitivity to wording. It provides no map from an adjective to a dependable creative circuit.
- [Maier, Schneider and Feuerriegel, CHI 2026](https://mcml.ai/publications/msf26/) report that reflective prompts preserved idea diversity and perceived ownership better than model-led rewriting in their ideation experiments. Their tasks cannot establish the ideal collaboration style for every project.
- [Lee, Liang and Yang, CoAuthor, CHI 2022, §5.2.2](https://cs.stanford.edu/~minalee/pdf/chi2022-coauthor.pdf#page=10) found little association between edit frequency and ownership or satisfaction in creative writing. Neither measures the pleasure of making directly.
- [Pennanen et al., 2026, §5.2.1](https://www.sciencedirect.com/science/article/pii/S2949882126001349) report greater ownership from editing, especially after single-prompt generation. Their exploratory analysis detected no corresponding difference in interest or enjoyment. Scores were high across conditions.
- [Bhat et al., Reactive Writers, 2026](https://arxiv.org/pdf/2603.10374#page=10) describe rejected suggestions influencing writers' thinking. Influence can also be an unwanted distraction.
- [Wu et al., CollabLLM, ICML 2025](https://proceedings.mlr.press/v267/wu25i.html) used simulated future interactions to train for collaboration. This is a precedent for rewarding downstream effects. It does not establish the objectives of any particular deployed system or measure creative joy.
