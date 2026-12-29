# Puts Node on the PATH if it's missing, and fails if it can't be found. Editors and
# other apps often can't find Node when it was installed with nvm.
#
# Used by the Git and Claude Code hooks. Load it from the repo's folder with
# `. scripts/load-node.sh`. Running it wouldn't change the caller's PATH.

if ! command -v node >/dev/null 2>&1; then
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    for nvm_script in "$NVM_DIR/nvm.sh" /opt/homebrew/opt/nvm/nvm.sh /usr/local/opt/nvm/nvm.sh; do
        [ -s "$nvm_script" ] || continue
        # Loads the default version, then switches to the one in .nvmrc if it's installed
        . "$nvm_script" >/dev/null 2>&1
        nvm use >/dev/null 2>&1
        break
    done
fi

command -v node >/dev/null 2>&1
