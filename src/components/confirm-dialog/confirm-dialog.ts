export interface ConfirmDialogOptions {
    title:        string
    message:      string
    confirmText?: string
    cancelText?:  string
}

export class ConfirmDialog extends HTMLElement {
    private resolver: ((confirmed: boolean) => void) | null = null

    constructor() {
        super()
        const shadow = this.attachShadow({ mode: 'open' })
        shadow.innerHTML = `
            <style>
                :host {
                    position: fixed;
                    inset: 0;
                    z-index: 40;
                    display: none;
                    place-items: center;
                    color: #e6e6e6;
                    font-family: 'Segoe UI', system-ui, sans-serif;
                }

                :host([open]) {
                    display: grid;
                }

                .backdrop {
                    position: absolute;
                    inset: 0;
                    background: rgba(0, 0, 0, 0.66);
                    backdrop-filter: blur(5px);
                }

                .panel {
                    position: relative;
                    width: min(430px, calc(100vw - 32px));
                    border: 1px solid #3b3b3b;
                    border-radius: 16px;
                    background: #171717;
                    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.58);
                    overflow: hidden;
                }

                .body {
                    padding: 22px 22px 18px;
                }

                h2 {
                    margin: 0 0 10px;
                    color: #fff;
                    font-size: 18px;
                    line-height: 1.25;
                }

                p {
                    margin: 0;
                    color: #a8a8a8;
                    font-size: 13px;
                    line-height: 1.6;
                }

                .actions {
                    display: flex;
                    justify-content: flex-end;
                    gap: 10px;
                    border-top: 1px solid #282828;
                    padding: 14px;
                    background: #121212;
                }

                button {
                    border: 1px solid #343434;
                    border-radius: 10px;
                    cursor: pointer;
                    font: inherit;
                    font-size: 12px;
                    font-weight: 750;
                    padding: 8px 13px;
                }

                .cancel {
                    background: #202020;
                    color: #cfcfcf;
                }

                .cancel:hover {
                    background: #292929;
                    color: #fff;
                }

                .confirm {
                    border-color: #8a2f2f;
                    background: #5a1f1f;
                    color: #ffdede;
                }

                .confirm:hover {
                    background: #752828;
                    color: #fff;
                }
            </style>
            <div class="backdrop" data-action="cancel"></div>
            <section class="panel" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
                <div class="body">
                    <h2 id="confirm-title"></h2>
                    <p id="confirm-message"></p>
                </div>
                <div class="actions">
                    <button class="cancel" type="button" data-action="cancel"></button>
                    <button class="confirm" type="button" data-action="confirm"></button>
                </div>
            </section>
        `
    }

    connectedCallback() {
        this.shadowRoot?.addEventListener('click', this.handleClick)
        window.addEventListener('keydown', this.handleKeyDown)
    }

    disconnectedCallback() {
        this.shadowRoot?.removeEventListener('click', this.handleClick)
        window.removeEventListener('keydown', this.handleKeyDown)
        this.resolve(false)
    }

    confirm(options: ConfirmDialogOptions): Promise<boolean> {
        this.resolve(false)
        this.setText('#confirm-title', options.title)
        this.setText('#confirm-message', options.message)
        this.setText('.confirm', options.confirmText ?? 'Confirm')
        this.setText('.cancel', options.cancelText ?? 'Cancel')
        this.setAttribute('open', '')

        return new Promise(resolve => {
            this.resolver = resolve
        })
    }

    private readonly handleClick = (event: Event) => {
        const target = event.target as HTMLElement
        const action = target.closest<HTMLElement>('[data-action]')?.dataset.action

        if (action === 'confirm') {
            this.resolve(true)
        }

        if (action === 'cancel') {
            this.resolve(false)
        }
    }

    private readonly handleKeyDown = (event: KeyboardEvent) => {
        if (!this.hasAttribute('open') || event.key !== 'Escape') {
            return
        }

        this.resolve(false)
    }

    private setText(selector: string, text: string) {
        const element = this.shadowRoot?.querySelector(selector)

        if (element) {
            element.textContent = text
        }
    }

    private resolve(confirmed: boolean) {
        if (!this.resolver) {
            return
        }

        const resolver = this.resolver
        this.resolver = null
        this.removeAttribute('open')
        resolver(confirmed)
    }
}

customElements.define('confirm-dialog', ConfirmDialog)
