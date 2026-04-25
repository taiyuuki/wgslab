import uniform_template from './uniform.html?raw'
import { keys } from '@/tools/main'
import {
    BUILTIN_UNIFORMS,
    type BuiltinUniformName,
    type UniformChangeDetail,
    calculateUniformLayout,
    createUniformCode,
    createUniformValues,
} from '@/tools/uniform'

export class UniformSet extends HTMLElement {

    checkedUniform = new Set<BuiltinUniformName>()
    uniformCode = ''
    isCollapsed = true
    private checkboxByName = new Map<BuiltinUniformName, HTMLInputElement>()
    private $checkedUniformList: HTMLElement | null = null
    private $count:              HTMLElement | null = null

    static get observedAttributes() { return ['checkedUniform'] }

    constructor() {
        super()
        this.innerHTML = uniform_template
    }

    connectedCallback() {

        const $setList = this.querySelector<HTMLElement>('#set-list')
        const $toggle = this.querySelector<HTMLButtonElement>('#uniform-toggle')
        const $panelBody = this.querySelector<HTMLElement>('#uniform-panel-body')
        const $toggleIcon = this.querySelector<HTMLElement>('#uniform-toggle-icon')
        this.$checkedUniformList = this.querySelector<HTMLElement>('#uniform-list')
        this.$count = this.querySelector<HTMLElement>('#uniform-count')

        if (!this.$checkedUniformList || !$setList || !$toggle || !$panelBody || !$toggleIcon || !this.$count) {
            return
        }

        const renderCollapseState = () => {
            $panelBody.classList.toggle('collapsed', this.isCollapsed)
            $toggle.setAttribute('aria-expanded', String(!this.isCollapsed))
            $toggleIcon.classList.toggle('-rotate-90', this.isCollapsed)
        }

        $toggle.addEventListener('click', () => {
            this.isCollapsed = !this.isCollapsed
            renderCollapseState()
        })

        const fragment = document.createDocumentFragment()
        keys(BUILTIN_UNIFORMS).forEach(n => {
            const $div = document.createElement('label')
            $div.className = 'flex cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/50 px-3 py-2.5 text-[11px] tracking-[0.08em] text-neutral-200 transition-colors hover:border-neutral-700 hover:bg-neutral-900'

            const $label = document.createElement('span')
            $label.textContent = BUILTIN_UNIFORMS[n].label

            const $checkbox = document.createElement('input')
            $checkbox.type = 'checkbox'
            $checkbox.name = n
            $checkbox.checked = this.checkedUniform.size > 0
                ? this.checkedUniform.has(n)
                : ['time', 'mouse', 'mouse_last', 'keyboard'].includes(n)
            $checkbox.className = 'h-4 w-4 rounded border-neutral-700 bg-neutral-950 text-neutral-200 accent-neutral-200'
            $checkbox.addEventListener('change', e => {
                const target = e.target as HTMLInputElement
                
                if (target.checked) {
                    this.checkedUniform.add(n)
                }
                else {
                    this.checkedUniform.delete(n)
                }

                this.renderUniformCode()
            })

            $div.append($label)
            $div.append($checkbox)
            fragment.appendChild($div)
            this.checkboxByName.set(n, $checkbox)

            if ($checkbox.checked) {
                this.checkedUniform.add(n)
            }
        })
        
        $setList?.append(fragment)
        this.renderUniformCode()
        renderCollapseState()
    }

    setCheckedUniforms(names: Iterable<BuiltinUniformName>) {
        this.checkedUniform = new Set(names)
        this.checkboxByName.forEach((checkbox, name) => {
            checkbox.checked = this.checkedUniform.has(name)
        })
        this.renderUniformCode()
    }

    private renderUniformCode() {
        if (!this.$checkedUniformList || !this.$count) {
            return
        }

        this.$count.textContent = `${this.checkedUniform.size} selected`
        const uniforms = createUniformValues(this.checkedUniform)
        const layoutResult = calculateUniformLayout(uniforms)
        const uniformCode = createUniformCode(uniforms)

        this.uniformCode = uniformCode
        this.$checkedUniformList.textContent = uniformCode
        this.dispatchEvent(new CustomEvent<UniformChangeDetail>('uniformchange', {
            bubbles: true,
            detail:  {
                uniforms,
                uniformCode,
                ...layoutResult,
            },
        }))
    }
}

customElements.define('uniform-set', UniformSet)
