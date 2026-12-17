# Gambiarra: build, test, install and run, for someone who is both the developer and the user.
#
#   make             what you can do (this list)
#   make status      what is set up, what is out of date, and the command that fixes it
#   make setup       everything for daily use, in one go
#
# Two copies of the extension, on purpose:
#   dist/chromium    the developer build: wiped by every build and by `make e2e`. Never load it in your daily browser.
#   $(USER_DIR)      the installed copy for your daily browser, changed only by `make install-user` / `make update`.
#
# Works with the make that ships with macOS (3.81).

NODE      ?= node
NPM       ?= npm
BIN_DIR   ?= $(HOME)/.local/bin
USER_DIR  ?= $(HOME)/.local/share/gambiarra/chromium
# The installed copy includes the `debugger` and `proxy` permissions (needed by the bridge's page access, which
# Chromium does not allow as optional ones). Use `make install-user FULL=0` for the lean build.
FULL      ?= 1
GB         = $(NODE) bridge/cli.mjs
export USER_DIR BIN_DIR

# Colors only on a terminal, and never with NO_COLOR (https://no-color.org). Checked on stderr: $(shell) captures stdout.
COLOR := $(shell [ -t 2 ] && [ -z "$$NO_COLOR" ] && echo 1)
ifeq ($(COLOR),1)
  B := \033[1m
  D := \033[2m
  G := \033[32m
  Y := \033[33m
  C := \033[36m
  N := \033[0m
endif
# Output helpers: `$(call ok,text)`, `$(call step,text)`, `$(call note,text)`
ok   = @printf '$(G)✓$(N) %s\n' '$(1)'
step = @printf '$(C)▸$(N) $(B)%s$(N)\n' '$(1)'
note = @printf '  $(D)%s$(N)\n' '$(1)'

.DEFAULT_GOAL := help
.PHONY: help status doctor where setup update keyword install-user install-cli uninstall-cli skills skills-copy skills-remove \
        hooks install-host uninstall-host bridge-status bridge-log reload \
        install build build-full typecheck test e2e e2e-full check watch dev-browser zip deploy store webstore-status clean distclean

##@ Start here

help: ## This list
	@printf '\n$(B)Gambiarra$(N) $(D)small browser tools, and a bridge for code assistants$(N)\n'
	@printf '\n  $(B)First time$(N)      make setup     then load the extension (make where)\n'
	@printf '  $(B)After changes$(N)   make update    rebuild, reinstall, reload the browser extension\n'
	@printf '  $(B)Something off?$(N)  make status    shows what to run\n'
	@awk -v b='$(B)' -v c='$(C)' -v n='$(N)' -v d='$(D)' 'BEGIN{FS=":.*## "} \
	  /^##@ /{printf "\n%s%s%s\n", b, substr($$0,5), n; next} \
	  /^[a-zA-Z0-9_-]+:.*## /{printf "  %s%-15s%s %s\n", c, $$1, n, $$2}' $(MAKEFILE_LIST)
	@printf '\n$(D)Options: FULL=0 (lean install, no page access)  USER_DIR=…  BIN_DIR=…  NO_COLOR=1$(N)\n\n'

status: ## What is set up, what is out of date, and which command fixes it
	@$(NODE) scripts/status.mjs

doctor: status ## Same as status

where: ## Where to "Load unpacked" in your browser (copies the path if it can)
	@test -f $(USER_DIR)/manifest.json || { printf '$(Y)Not installed yet.$(N) Run: make install-user\n'; exit 1; }
	@printf '\n$(B)Load unpacked from:$(N)\n\n    $(USER_DIR)\n\n'
	@printf '  chrome://extensions > Developer mode > Load unpacked > that folder.\n'
	@printf '  After an update: make update (reloads it for you when the bridge is on), or press the reload icon.\n\n'
	@if command -v pbcopy >/dev/null 2>&1; then printf '%s' '$(USER_DIR)' | pbcopy; printf '  $(D)(path copied to the clipboard)$(N)\n\n'; fi

setup: install install-user install-cli skills install-host ## Everything for daily use: build, install, command, skills, bridge helper
	@$(MAKE) --no-print-directory path-hint
	@printf '\n$(G)Done.$(N) Last steps, in the browser:\n'
	@printf '  1. chrome://extensions > Developer mode > Load unpacked > $(B)$(USER_DIR)$(N)\n'
	@printf '  2. Open its settings. A welcome tour starts on first install; Browser bridge connects assistants.\n'
	@printf '  3. $(D)make status$(N) to check.\n\n'

##@ Daily use

update: install-user reload ## After pulling or editing: rebuild, reinstall, and reload the extension in your browser if it is connected

install-user: ## Build and copy the extension to the folder you load in your daily browser
	$(call step,Building the extension$(if $(filter 1,$(FULL)), (full),))
	@$(NODE) scripts/build.mjs chromium $(if $(filter 1,$(FULL)),--full) --keyword="$$($(NODE) scripts/keyword.mjs)" --out=dist/user
	@mkdir -p $(USER_DIR)
	@rsync -a --delete dist/user/ $(USER_DIR)/
	$(call ok,Installed to $(USER_DIR))
	$(call note,First time: make where. After an update: make reload, or the reload icon on chrome://extensions.)

keyword: ## The address bar keyword of your installed copy: make keyword K=gg (K=g for the default), then make update
	@if [ -n "$(K)" ]; then $(NODE) scripts/keyword.mjs set "$(K)" >/dev/null && printf '$(G)✓$(N) Address bar keyword: %s. Run make update to use it.\n' "$(K)"; \
	else printf 'Address bar keyword: %s  (change it: make keyword K=gg)\n' "$$($(NODE) scripts/keyword.mjs)"; fi

reload: ## Reload the installed extension through the bridge (does nothing if it is not connected)
	@if $(GB) status >/dev/null 2>&1; then \
	  $(GB) call ext.reload --client make >/dev/null 2>&1 && printf '$(G)✓$(N) Extension reloaded in the browser\n' || printf '$(Y)!$(N) Could not reload it\n'; \
	else printf '$(D)  The browser is not connected to the bridge: press the reload icon on chrome://extensions.$(N)\n'; fi

install-cli: ## Put the `gambiarra` command in ~/.local/bin (a link to this checkout)
	@mkdir -p $(BIN_DIR)
	@chmod +x bridge/cli.mjs
	@ln -sf $(CURDIR)/bridge/cli.mjs $(BIN_DIR)/gambiarra
	$(call ok,Linked $(BIN_DIR)/gambiarra)
	@$(MAKE) --no-print-directory path-hint

path-hint:
	@case ":$$PATH:" in *":$(BIN_DIR):"*) ;; *) printf '$(Y)!$(N) $(BIN_DIR) is not on your PATH: add it, or assistants will not find `gambiarra`.\n';; esac

uninstall-cli: ## Remove the `gambiarra` command
	@rm -f $(BIN_DIR)/gambiarra
	$(call ok,Removed $(BIN_DIR)/gambiarra)

skills: ## Install the assistant skill for Claude Code and Codex (links: edits here are live)
	@$(GB) skill install

skills-copy: ## Same, but copies the skill instead of linking it
	@$(GB) skill install --copy

skills-remove: ## Remove the skill from Claude Code and Codex
	@$(GB) skill uninstall

##@ Bridge for code assistants (the helper is started by the browser; there is nothing to run)

install-host: ## One time: let your browser start the bridge helper (no password, no server, nothing keeps running)
	@$(GB) install-host

uninstall-host: ## Undo install-host
	@$(GB) uninstall-host

bridge-status: ## Is the browser connected to the bridge
	@$(GB) status

bridge-log: ## Follow the audit log: every call an assistant makes
	@$(GB) log -n 20 -f

##@ Develop

install: ## npm ci, and the pre-commit check (every change to the extension needs a new version)
	$(call step,Installing dependencies)
	@$(NPM) ci --silent
	$(call ok,Dependencies installed)
	@$(MAKE) --no-print-directory hooks

hooks: ## Check before each commit that a change to the extension bumps the version and the changelog
	@git config core.hooksPath .githooks
	$(call ok,Pre-commit check on: a commit that changes the extension needs a new version in package.json and a CHANGELOG entry)

check: ## Typecheck + unit tests + build: run before committing
	$(call step,Typecheck)
	@$(NPM) run --silent typecheck
	$(call step,Unit tests)
	@$(NPM) test --silent
	$(call step,Build)
	@$(NPM) run --silent build
	$(call ok,All checks passed)

test: ## Unit tests (engine, policy, extractors, helper)
	@$(NPM) test --silent

typecheck: ## tsc
	@$(NPM) run --silent typecheck

e2e: ## Run the extension in a real Chromium (needs: npx playwright install chromium)
	@$(NPM) run --silent test:e2e

e2e-full: ## Same for the full variant: page access, and that assistants cannot reach the extension itself
	@$(NODE) scripts/build.mjs chromium --full --test
	@npx playwright test full; status=$$?; $(NODE) scripts/build.mjs chromium; exit $$status

build: ## Build dist/chromium and dist/gecko (the lean build)
	@$(NPM) run --silent build

build-full: ## Build dist/chromium with debugger and proxy permissions (every bridge capability)
	@$(NODE) scripts/build.mjs chromium --full

watch: ## Rebuild dist/chromium when the sources change
	@$(NODE) scripts/watch.mjs

dev-browser: build ## A separate Chromium with its own profile and dist/chromium loaded; reloads on rebuild (use with watch)
	@$(NODE) scripts/dev-browser.mjs

##@ Publish

deploy: ## Publish the version in package.json: checks, pushes main, tags it, GitHub release with the zip, then make update (DRY=1: checks only)
	@$(NODE) scripts/deploy.mjs $(if $(DRY),--dry-run)

store: ## Build the Chrome Web Store zip and regenerate the listing images
	@$(NODE) scripts/store.mjs

webstore-status: ## Check the Chrome Web Store with CWS_SERVICE_ACCOUNT_FILE or CWS_SERVICE_ACCOUNT
	@$(NODE) scripts/webstore.mjs status

##@ Housekeeping

zip: ## dist/gambiarra-chromium.zip of the lean build, for sharing
	@$(NPM) run --silent build:chromium
	@rm -f dist/gambiarra-chromium.zip
	@cd dist/chromium && zip -qr ../gambiarra-chromium.zip .
	@echo dist/gambiarra-chromium.zip

clean: ## Remove build output and test results (keeps the installed copy and your bridge config)
	@rm -rf dist test-results playwright-report
	$(call ok,Cleaned)

distclean: clean ## Also remove node_modules and the dev browser profile
	@rm -rf node_modules .dev-profile
