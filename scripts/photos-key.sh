#!/bin/bash
# Prints the name that CI saves the photos under. It changes whenever a photo is
# added, replaced or removed. Shared by the workflows so the names always match.
#
# The name has to be the same on every system. That's why it sorts with LC_ALL=C,
# and hashes with Git, because not every system has sha256sum.
set -euo pipefail

hash=$(git lfs ls-files --long | cut -d ' ' -f 1 | LC_ALL=C sort | git hash-object --stdin)
echo "photos-$hash"
