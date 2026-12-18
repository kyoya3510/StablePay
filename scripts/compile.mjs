import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const root = process.cwd();
const sources = Object.fromEntries(
  ['MockUSD.sol', 'StablePay.sol'].map((name) => [
    `contracts/${name}`,
    { content: fs.readFileSync(path.join(root, 'contracts', name), 'utf8') },
  ]),
);

const input = {
  language: 'Solidity',
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'shanghai',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
};

function findImports(importPath) {
  const candidate = path.resolve(root, 'node_modules', importPath);
  if (!candidate.startsWith(path.join(root, 'node_modules') + path.sep)) {
    return { error: 'Import outside node_modules not allowed' };
  }
  try {
    return { contents: fs.readFileSync(candidate, 'utf8') };
  } catch {
    return { error: `Cannot resolve ${importPath} (run npm install first)` };
  }
}

const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
for (const err of output.errors ?? []) {
  if (err.severity === 'error') console.error(err.formattedMessage);
  else console.warn(err.formattedMessage);
}
if (output.errors?.some((err) => err.severity === 'error')) process.exit(1);
fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
for (const contractName of ['MockUSD', 'StablePay']) {
  const contract = output.contracts[`contracts/${contractName}.sol`][contractName];
  const artifact = { contractName, abi: contract.abi, bytecode: `0x${contract.evm.bytecode.object}` };
  fs.writeFileSync(
    path.join(root, 'artifacts', `${contractName}.json`),
    JSON.stringify(artifact, null, 2),
  );
  console.log(`Compiled ${contractName}`);
}
