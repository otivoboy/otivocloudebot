import type * as BlocklyType from 'blockly';

let registeredWorkspace: any = null;

export function setDerivWorkspace(workspace: any): void {
  registeredWorkspace = workspace;
  if (!workspace || typeof workspace.registerToolboxCategoryCallback !== 'function') return;

  workspace.registerToolboxCategoryCallback('PROCEDURE', (ws: any) => {
    const blocks: any[] = [];
    const createBlockXml = (type: string, fields?: Record<string, string>, mutation?: { name: string; args?: string[] }) => {
      const doc = BlocklyUtils.createXmlElement('block');
      doc.setAttribute('type', type);
      if (mutation) {
        const mut = BlocklyUtils.createXmlElement('mutation');
        mut.setAttribute('name', mutation.name);
        if (mutation.args) {
          for (const a of mutation.args) {
            const argEl = BlocklyUtils.createXmlElement('arg');
            argEl.setAttribute('name', a);
            mut.appendChild(argEl);
          }
        }
        doc.appendChild(mut);
      }
      if (fields) {
        for (const [k, v] of Object.entries(fields)) {
          const f = BlocklyUtils.createXmlElement('field');
          f.setAttribute('name', k);
          f.textContent = v;
          doc.appendChild(f);
        }
      }
      return doc;
    };

    blocks.push(createBlockXml('procedures_defnoreturn'));
    blocks.push(createBlockXml('procedures_defreturn'));
    blocks.push(createBlockXml('procedures_ifreturn'));

    const allBlocks = ws.getAllBlocks(false);
    for (const b of allBlocks) {
      if (b.type === 'procedures_defnoreturn' && typeof b.getProcedureDef === 'function') {
        const [name, args] = b.getProcedureDef();
        blocks.push(createBlockXml('procedures_callnoreturn', undefined, { name, args }));
      } else if (b.type === 'procedures_defreturn' && typeof b.getProcedureDef === 'function') {
        const [name, args] = b.getProcedureDef();
        blocks.push(createBlockXml('procedures_callreturn', undefined, { name, args }));
      }
    }

    return blocks;
  });
}

export function getDerivWorkspace(): any {
  return registeredWorkspace;
}

const BlocklyUtils = {
  createXmlElement(tag: string): Element {
    const doc = document.implementation.createDocument(null, 'xml', null);
    return doc.createElement(tag);
  },
};

export function registerProcedureBlocks(Blockly: typeof BlocklyType): void {
  const getSafeProcedureName = (name: string): string => {
    const cleaned = String(name || 'do something').replace(/[^a-zA-Z0-9_]/g, '_');
    return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `fn_${cleaned}`;
  };

  if (!Blockly.Blocks['procedures_defnoreturn']) {
    Blockly.Blocks['procedures_defnoreturn'] = {
      init: function () {
        this.appendDummyInput()
          .appendField('to')
          .appendField(new Blockly.FieldTextInput('do something'), 'NAME');
        this.appendStatementInput('STACK').appendField('');
        this.setColour('#78909c');
        this.setTooltip('Creates a reusable function with no output.');
        this.arguments_ = [];
      },
      getProcedureDef: function () {
        return [this.getFieldValue('NAME'), this.arguments_ || [], false];
      },
    };
  }

  if (!Blockly.Blocks['procedures_defreturn']) {
    Blockly.Blocks['procedures_defreturn'] = {
      init: function () {
        this.appendDummyInput()
          .appendField('to')
          .appendField(new Blockly.FieldTextInput('get value'), 'NAME');
        this.appendStatementInput('STACK').appendField('');
        this.appendValueInput('RETURN').setAlign(Blockly.inputs.Align.RIGHT).appendField('return');
        this.setColour('#78909c');
        this.setTooltip('Creates a reusable function that returns a value.');
        this.arguments_ = [];
      },
      getProcedureDef: function () {
        return [this.getFieldValue('NAME'), this.arguments_ || [], true];
      },
    };
  }

  if (!Blockly.Blocks['procedures_callnoreturn']) {
    Blockly.Blocks['procedures_callnoreturn'] = {
      init: function () {
        this.appendDummyInput('TOPROW').appendField(new Blockly.FieldTextInput('do something'), 'NAME');
        this.setPreviousStatement(true, null);
        this.setNextStatement(true, null);
        this.setColour('#78909c');
        this.setTooltip('Calls the user-defined function.');
        this.arguments_ = [];
      },
      getProcedureCall: function () {
        return this.getFieldValue('NAME');
      },
      renameProcedure: function (oldName: string, newName: string) {
        if (this.getFieldValue('NAME') === oldName) {
          this.setFieldValue(newName, 'NAME');
        }
      },
      mutationToDom: function () {
        const container = BlocklyUtils.createXmlElement('mutation');
        container.setAttribute('name', this.getFieldValue('NAME') || '');
        for (const arg of this.arguments_ || []) {
          const p = BlocklyUtils.createXmlElement('arg');
          p.setAttribute('name', arg);
          container.appendChild(p);
        }
        return container;
      },
      domToMutation: function (xmlElement: Element) {
        const name = xmlElement.getAttribute('name');
        if (name) {
          this.setFieldValue(name, 'NAME');
        }
        const args: string[] = [];
        for (let i = 0; i < xmlElement.childNodes.length; i++) {
          const node = xmlElement.childNodes[i] as Element;
          if (node.nodeName?.toLowerCase() === 'arg') {
            const argName = node.getAttribute('name');
            if (argName) args.push(argName);
          }
        }
        this.arguments_ = args;
      },
    };
  }

  if (!Blockly.Blocks['procedures_callreturn']) {
    Blockly.Blocks['procedures_callreturn'] = {
      init: function () {
        this.appendDummyInput('TOPROW').appendField(new Blockly.FieldTextInput('get value'), 'NAME');
        this.setOutput(true, null);
        this.setColour('#78909c');
        this.setTooltip('Calls the user-defined function and uses its output.');
        this.arguments_ = [];
      },
      getProcedureCall: function () {
        return this.getFieldValue('NAME');
      },
      renameProcedure: function (oldName: string, newName: string) {
        if (this.getFieldValue('NAME') === oldName) {
          this.setFieldValue(newName, 'NAME');
        }
      },
      mutationToDom: function () {
        const container = BlocklyUtils.createXmlElement('mutation');
        container.setAttribute('name', this.getFieldValue('NAME') || '');
        return container;
      },
      domToMutation: function (xmlElement: Element) {
        const name = xmlElement.getAttribute('name');
        if (name) this.setFieldValue(name, 'NAME');
      },
    };
  }

  if (!Blockly.Blocks['procedures_ifreturn']) {
    Blockly.Blocks['procedures_ifreturn'] = {
      init: function () {
        this.appendValueInput('CONDITION').setCheck('Boolean').appendField('if');
        this.appendValueInput('VALUE').appendField('return');
        this.setInputsInline(true);
        this.setPreviousStatement(true, null);
        this.setNextStatement(true, null);
        this.setColour('#78909c');
        this.setTooltip('If condition is true, return the value from the function.');
      },
    };
  }

  // Ensure JavaScript generators produce async-compatible function defs & awaited calls
  const { javascriptGenerator, Order } = (window as any).__blocklyJsRef || {};
  void javascriptGenerator;
  void Order;
  void getSafeProcedureName;
}

export function registerProcedureGenerators(javascriptGenerator: any, Order: any): void {
  const safeFn = (name: string): string => {
    const cleaned = String(name || 'fn').replace(/[^a-zA-Z0-9_]/g, '_');
    return `_proc_${/^[a-zA-Z_]/.test(cleaned) ? cleaned : 'fn_' + cleaned}`;
  };

  javascriptGenerator.forBlock['procedures_defnoreturn'] = function (block: any) {
    const fnName = safeFn(block.getFieldValue('NAME') || 'do_something');
    const branch = javascriptGenerator.statementToCode(block, 'STACK') || '';
    const args: string[] = Array.isArray(block.arguments_)
      ? block.arguments_.map((a: string) => safeFn(a))
      : [];
    return `async function ${fnName}(${args.join(', ')}) {\n${branch}}\n`;
  };

  javascriptGenerator.forBlock['procedures_defreturn'] = function (block: any) {
    const fnName = safeFn(block.getFieldValue('NAME') || 'get_value');
    const branch = javascriptGenerator.statementToCode(block, 'STACK') || '';
    const retVal = javascriptGenerator.valueToCode(block, 'RETURN', Order.NONE) || 'undefined';
    const args: string[] = Array.isArray(block.arguments_)
      ? block.arguments_.map((a: string) => safeFn(a))
      : [];
    return `async function ${fnName}(${args.join(', ')}) {\n${branch}  return ${retVal};\n}\n`;
  };

  javascriptGenerator.forBlock['procedures_callnoreturn'] = function (block: any) {
    const fnName = safeFn(block.getFieldValue('NAME') || 'do_something');
    const args: string[] = [];
    for (let i = 0; i < (block.arguments_?.length || 0); i++) {
      args.push(javascriptGenerator.valueToCode(block, 'ARG' + i, Order.NONE) || 'null');
    }
    return `if (typeof ${fnName} === 'function') await ${fnName}(${args.join(', ')});\n`;
  };

  javascriptGenerator.forBlock['procedures_callreturn'] = function (block: any) {
    const fnName = safeFn(block.getFieldValue('NAME') || 'get_value');
    const args: string[] = [];
    for (let i = 0; i < (block.arguments_?.length || 0); i++) {
      args.push(javascriptGenerator.valueToCode(block, 'ARG' + i, Order.NONE) || 'null');
    }
    return [`(typeof ${fnName} === 'function' ? await ${fnName}(${args.join(', ')}) : undefined)`, Order.AWAIT];
  };

  javascriptGenerator.forBlock['procedures_ifreturn'] = function (block: any) {
    const cond = javascriptGenerator.valueToCode(block, 'CONDITION', Order.NONE) || 'false';
    const val = javascriptGenerator.valueToCode(block, 'VALUE', Order.NONE) || 'undefined';
    return `if (${cond}) { return ${val}; }\n`;
  };
}
