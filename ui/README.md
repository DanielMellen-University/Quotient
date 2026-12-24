# Blood UI workspace stub

This package reserves the UI namespace without requiring a browser,
graphics libraries, or a Linux display. It currently exposes no entry point.
Run `blood check` from the workspace root to check the empty package along
with the engine.

QT-009 will test Blood's [native toolkit][ui] and [browser adapter][web]. Both
links point to the same revision as the pinned Blood 0.0.21 release.
That spike should add the actual dependencies, measure the polish gates,
and record the go/no-go result. This ticket does not choose or scaffold
the Flutter fallback.

[ui]: https://github.com/anomalyco/blood/tree/37743b769c9addf5c6ed0357caede6d6e8979992/pkg/ui
[web]: https://github.com/anomalyco/blood/tree/37743b769c9addf5c6ed0357caede6d6e8979992/pkg/ui/web
