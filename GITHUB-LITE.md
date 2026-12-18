# GitHub Lite Package

This is a source package of AI Video Studio. The original `LICENSE`, `NOTICE`, and author credit in `README.md` are retained.

To keep this package small, generated dependencies and the optional bundled sample audio collections were left out:

- `node_modules/`, `scripts/.venv/`, and `scripts/node_modules/` are recreated by the install scripts.
- `assets/music/` and `assets/sfx/` contain optional built-in sample tracks and sound effects. Copy those folders from the full distribution if you want the bundled audio library.

Install with `install.cmd` on Windows, or follow the setup instructions in `README.md`. Do not commit generated dependency folders after installing.


For the complete source upload, run upload-to-github.ps1 in PowerShell. It clones your repository, copies the package into the clone, commits, and pushes. Git for Windows must be installed and authenticated first.
