# Contributing to RepoVerse

Use the [local setup](README.md#local-development) to run the frontend and API. File a focused issue with a public repository and exact file paths when reporting an analysis problem. Mention the commit shown in the workspace footer because the default branch can move.

- Add a focused regression test when you change import resolution, URL validation, layout, or request behavior. Run the checks in the README.
- Keep GitHub fixture responses small. Automated tests use a mocked GitHub transport and do not require network access or credentials.
- Check changes to the explorer at desktop and narrow widths. For 3D changes, check the 2D view and reduced-motion behavior too.
- Describe the observed behavior, the proposed change, and the commands you ran in your pull request. Include screenshots for visible changes.
