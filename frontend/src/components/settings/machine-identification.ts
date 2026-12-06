export type MachineProvider = "cielo" | "stone" | "pagbank";

export type MachineReading = {
  provider: MachineProvider | null;
  terminalCode: string | null;
  serialNo: string | null;
  merchantId: string | null;
  name: string | null;
};

const PROVIDERS: Array<{ provider: MachineProvider; label: string; words: string[] }> = [
  { provider: "cielo", label: "Cielo", words: ["cielo", "lio"] },
  { provider: "pagbank", label: "PagBank", words: ["pagbank", "pagseguro", "moderninha"] },
  { provider: "stone", label: "Stone", words: ["stone"] },
];

export function readMachineIdentification(text: string): MachineReading {
  const folded = fold(text);
  const provider = PROVIDERS.find((item) => item.words.some((word) => folded.includes(word))) ?? null;
  const terminalCode = labeledValue(folded, ["numero logico", "n logico", "logical number", "terminal"], "digits");
  const serialNo = labeledValue(folded, ["numero de serie", "n de serie", "serial", "s/n"], "token");
  const merchantId = labeledValue(folded, ["merchant", "estabelecimento", "codigo ec", "ec:"], "digits");
  const name = provider && terminalCode ? `${provider.label} ${terminalCode}` : null;
  return {
    provider: provider?.provider ?? null,
    terminalCode,
    serialNo,
    merchantId,
    name,
  };
}

function fold(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function labeledValue(folded: string, labels: string[], mode: "digits" | "token") {
  for (const label of labels) {
    const at = folded.indexOf(label);
    if (at < 0) {
      continue;
    }
    const window = folded.slice(at + label.length, at + label.length + 48);
    const match = mode === "digits" ? window.match(/\d{5,20}/) : window.match(/[a-z0-9][a-z0-9-]{4,24}/);
    if (match) {
      return match[0].toUpperCase();
    }
  }
  return null;
}
