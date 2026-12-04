"""Deterministic CPU training on the frozen masked floor-plan action protocol."""

import argparse
import gzip
import hashlib
import json
import platform
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn


SEED = 19427
BATCH = 128
HIDDEN = 48
EMBED = 12


def linear_features(values):
    """Rebuild the frozen autoregressive model's exact feature contract."""
    area_program_features = values[..., 2]
    remaining_baths = values[..., 18]
    all_baths_remaining = (area_program_features > -1) & (
        (remaining_baths * 3 - area_program_features - 2).abs() < .00001)
    return torch.cat((torch.ones_like(values[..., :1]), values,
                      all_baths_remaining.unsqueeze(-1),
                      (values[..., 27] * values[..., 17]).unsqueeze(-1),
                      (values[..., 28] * values[..., 17]).unsqueeze(-1)), dim=-1)


class ActionModel(nn.Module):
    def __init__(self, architecture, features, stages, classes):
        super().__init__()
        self.architecture = architecture
        self.classes = classes
        if architecture == "linear":
            counts = [2, 6] + [classes] * (stages - 2)
            self.linear = nn.ModuleList(nn.Linear(features + 4, count, bias=False) for count in counts)
            return
        self.stage = nn.Embedding(stages, EMBED)
        if architecture == "gru":
            self.previous = nn.Embedding(1 + stages * classes, EMBED)
            self.gru = nn.GRU(features + 2 * EMBED, HIDDEN, batch_first=True)
        else:
            self.hidden1 = nn.Linear(features + EMBED, HIDDEN)
            self.hidden2 = nn.Linear(HIDDEN, HIDDEN)
        self.head = nn.Linear(HIDDEN, classes)

    def forward(self, stage, values, previous):
        if self.architecture == "linear":
            x = linear_features(values)
            logits = x.new_zeros((*stage.shape, self.classes))
            for i, head in enumerate(self.linear):
                at = stage == i
                row = head(x[at])
                logits[at] = nn.functional.pad(row, (0, self.classes - head.out_features))
            return logits
        x = torch.cat((values, self.stage(stage)), dim=-1)
        if self.architecture == "gru":
            x = torch.cat((x, self.previous(previous)), dim=-1)
            x, _ = self.gru(x)
        else:
            x = self.hidden2(self.hidden1(x).relu()).relu()
        return self.head(x)


def tensors(rows, classes):
    size, steps = len(rows), max(len(trace) for _, trace in rows)
    width = len(rows[0][1][0][3])
    values = np.zeros((size, steps, width), np.float32)
    stage = np.zeros((size, steps), np.int64)
    previous = np.zeros_like(stage)
    target = np.full_like(stage, -100)
    masks = np.ones_like(stage)
    weights = np.empty(size, np.float32)
    for i, (weight, trace) in enumerate(rows):
        weights[i] = weight
        last = 0
        for j, (step, mask, choice, vector) in enumerate(trace):
            values[i, j], stage[i, j], previous[i, j], masks[i, j] = vector, step, last, mask
            if mask & (mask - 1):
                target[i, j] = choice
            last = 1 + classes * step + choice
    options = (masks[..., None] >> np.arange(classes)) & 1
    return tuple(map(torch.from_numpy, (stage, values, previous, target, options.astype(bool), weights)))


def epoch(model, data, order, optimizer=None, quality_weighted=False):
    totals = np.zeros(5)
    model.train(optimizer is not None)
    with torch.set_grad_enabled(optimizer is not None):
        for i in order.split(BATCH):
            stage, values, previous, target, allowed, score = (field[i] for field in data)
            logits = model(stage, values, previous).masked_fill(~allowed, -1e9)
            losses = nn.functional.cross_entropy(logits.transpose(1, 2), target, reduction="none")
            valid = target != -100
            count = valid.sum()
            weight = score[:, None]
            weighted = (weight * losses).sum()
            weighted_count = (weight * valid).sum()
            loss = weighted / weighted_count if quality_weighted else losses.sum() / count
            if optimizer is not None:
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 2)
                optimizer.step()
            totals += [losses.detach().sum().item(), count.item(), weighted.detach().item(),
                       weighted_count.item(), ((logits.argmax(-1) == target) & valid).sum().item()]
    nll, count, weighted, weight_count, hits = totals
    return {"nll": nll / count, "weightedNll": weighted / weight_count, "accuracy": hits / count}


def train_arm(name, architecture, quality_weighted, source, datasets, manifest, config):
    begin = time.perf_counter()
    train, validation = datasets
    torch.manual_seed(config.seed)
    order = torch.Generator().manual_seed(config.seed + 1)
    feature_count = train[1].shape[-1]
    stages, classes = source["stages"], source["classes"]
    model = ActionModel(architecture, feature_count, len(stages), classes)
    optimizer = torch.optim.AdamW(model.parameters(), lr=.003, weight_decay=.01)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, config.epochs, eta_min=.00035)
    best_score = float("inf")
    history, best = [], None
    for i in range(1, config.epochs + 1):
        training = epoch(model, train, torch.randperm(len(train[0]), generator=order), optimizer, quality_weighted)
        valid = epoch(model, validation, torch.arange(len(validation[0])))
        history.append({"epoch": i, "lr": schedule.get_last_lr()[0], "train": training, "validation": valid})
        schedule.step()
        if valid["nll"] < best_score:
            best_score = valid["nll"]
            best = i, {key: value.detach().clone() for key, value in model.state_dict().items()}
        print(f"{name} {i:02}: train NLL {training['nll']:.4f} val NLL {valid['nll']:.4f}", flush=True)
    best_epoch, state = best
    model.load_state_dict(state)
    model.eval()
    # Check one complete autoregressive trace against the independent Node implementation.
    stage, values, previous, _, _, _ = (t[:1] for t in validation)
    trace = source["validation"][0][1]
    with torch.no_grad():
        reference = model(stage, values, previous)[0, :len(trace)].tolist()
    weights = {key: value.tolist() for key, value in state.items()}
    parameters = sum(p.numel() for p in model.parameters())
    checkpoint = {
        "schema": "irge.research.pilot6-checkpoint/1", "name": name, "architecture": architecture,
        "seed": config.seed, "epoch": best_epoch, "features": feature_count, "stages": stages, "classes": classes,
        "parameters": parameters, "qualityWeighted": quality_weighted, "datasetSha256": manifest,
        "weights": weights,
    }
    file = config.out / f"{name}.json"
    file.write_text(json.dumps(checkpoint, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    fixture = {"trace": trace, "logits": reference}
    (config.out / f"{name}-parity.json").write_text(json.dumps(fixture), encoding="utf-8")
    return {
        "architecture": architecture, "qualityWeighted": quality_weighted, "parameters": parameters,
        "seconds": time.perf_counter() - begin, "bestEpoch": best_epoch,
        "checkpointSha256": hashlib.sha256(file.read_bytes()).hexdigest(), "history": history,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("actions", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--threads", type=int, default=3)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--arms", nargs="+", choices=["linear", "mlp", "gru", "gru-quality", "mlp-quality"],
                        default=["linear", "mlp", "gru", "gru-quality", "mlp-quality"])
    config = parser.parse_args()
    if config.epochs < 1 or config.threads < 1:
        parser.error("epochs and threads must be positive")
    torch.set_num_threads(config.threads)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)
    config.out.mkdir(parents=True, exist_ok=True)
    manifest = hashlib.sha256(config.actions.read_bytes()).hexdigest()
    with gzip.open(config.actions, "rt", encoding="utf-8") as file:
        source = json.load(file)
    datasets = tuple(tensors(source[split], source["classes"]) for split in ("train", "validation"))
    # The training set is represented in compact tensors from this point onward.
    del source["train"]
    source["validation"] = source["validation"][:1]
    report = {"python": platform.python_version(), "torch": torch.__version__, "numpy": np.__version__,
              "device": "cpu", "threads": config.threads, "seed": config.seed, "batchSize": BATCH,
              "epochs": config.epochs, "datasetSha256": manifest, "arms": {}}
    for name in config.arms:
        architecture = name.split("-")[0]
        report["arms"][name] = train_arm(name, architecture, name.endswith("-quality"),
                                        source, datasets, manifest, config)
        (config.out / "training.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
