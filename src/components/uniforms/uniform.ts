import uniform_template from './uniform.html?raw'
import { keys } from '@/tools/main'

enum UniformType {
    Float,
    Vec2,
    Vec3,
    Vec4,
}

const BuiltinUniform = {
    time:       {
        label: 'Time',
        type:  UniformType.Float,
    },
    frame: {
        label: 'Frame',
        type:  UniformType.Float,
    },
    resolution: {
        label: 'Resolution',
        type:  UniformType.Vec2,
    },
}

type Uniform = keyof typeof BuiltinUniform

export class UniformSet extends HTMLElement {

    checkedUniform = new Set<Uniform>()
    uniformCode = ''
    isCollapsed = true

    static get observedAttributes() { return ['checkedUniform'] }

    constructor() {
        super()
        this.innerHTML = uniform_template
    }

    connectedCallback() {

        const $checkedUniformList = this.querySelector<HTMLElement>('#uniform-list')
        const $setList = this.querySelector<HTMLElement>('#set-list')
        const $toggle = this.querySelector<HTMLButtonElement>('#uniform-toggle')
        const $panelBody = this.querySelector<HTMLElement>('#uniform-panel-body')
        const $toggleIcon = this.querySelector<HTMLElement>('#uniform-toggle-icon')
        const $count = this.querySelector<HTMLElement>('#uniform-count')

        if (!$checkedUniformList || !$setList || !$toggle || !$panelBody || !$toggleIcon || !$count) {
            return
        }

        const renderCollapseState = () => {
            $panelBody.classList.toggle('hidden', this.isCollapsed)
            $toggle.setAttribute('aria-expanded', String(!this.isCollapsed))
            $toggleIcon.classList.toggle('-rotate-90', this.isCollapsed)
        }

        const renderUniformCode = () => {
            $count.textContent = `${this.checkedUniform.size} selected`

            if (this.checkedUniform.size > 0) {
                let uniformCode = 'struct Uniforms {\n'
                for (const u_name of this.checkedUniform) {
                    const u = BuiltinUniform[u_name]
                    uniformCode += `\t${u_name}: `
                    switch (u.type) {
                        case UniformType.Float:
                            uniformCode += 'f32,\n'
                            break
                        case UniformType.Vec2:
                            uniformCode += 'vec2f,\n'
                            break
                        case UniformType.Vec3:
                            uniformCode += 'vec3f,\n'
                            break
                        case UniformType.Vec4:
                            uniformCode += 'vec4f,\n'
                            break
                    }
                }
                uniformCode += '}\n'
                uniformCode += '@group(0) @binding(0) var<uniform> uniforms: Uniforms;'

                this.uniformCode = uniformCode
                $checkedUniformList.textContent = uniformCode

                return
            }

            this.uniformCode = ''
            $checkedUniformList.textContent = ''
        }

        $toggle.addEventListener('click', () => {
            this.isCollapsed = !this.isCollapsed
            renderCollapseState()
        })

        const fragment = document.createDocumentFragment()
        keys(BuiltinUniform).forEach(n => {
            const $div = document.createElement('label')
            $div.className = 'flex cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/50 px-3 py-2.5 text-[11px] tracking-[0.08em] text-neutral-200 transition-colors hover:border-neutral-700 hover:bg-neutral-900'

            const $label = document.createElement('span')
            $label.textContent = BuiltinUniform[n].label

            const $checkbox = document.createElement('input')
            $checkbox.type = 'checkbox'
            $checkbox.name = n
            $checkbox.checked = n === 'time'
            $checkbox.className = 'h-4 w-4 rounded border-neutral-700 bg-neutral-950 text-neutral-200 accent-neutral-200'
            $checkbox.addEventListener('change', e => {
                const target = e.target as HTMLInputElement
                
                if (target.checked) {
                    this.checkedUniform.add(n)
                }
                else {
                    this.checkedUniform.delete(n)
                }

                renderUniformCode()
            })

            $div.append($label)
            $div.append($checkbox)
            fragment.appendChild($div)

            if ($checkbox.checked) {
                this.checkedUniform.add(n)
            }
        })
        
        $setList?.append(fragment)
        renderUniformCode()
        renderCollapseState()
    }
}

customElements.define('uniform-set', UniformSet)
