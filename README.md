# Volcano

A web guitar effect where the fuzz lives inside the delay's feedback loop.
Every repeat is fuzzed again, so the echoes grow, break up and darken like
cooling lava, and with enough heat the loop erupts and sustains itself.

Built with the Web Audio API: plain HTML and JavaScript modules, no build step.

## Run

```bash
python3 -m http.server 8001
```

Then open http://localhost:8001/ (from this folder) in Chrome, plug the guitar
into an audio interface and press the start button. Use headphones or monitors
and turn off the interface's direct monitoring.

## Status

Sound prototype. See [SPEC.md](SPEC.md) for the design.
