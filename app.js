// Configuration
const CONFIG = {
    CHAIN_ID: '0x7bb', // 1979 in hex
    CHAIN_NAME: 'Ritual Testnet',
    RPC_URL: 'https://rpc.ritualfoundation.org',
    CURRENCY_SYMBOL: 'RITUAL',
    EXPLORER_URL: 'https://explorer.ritualfoundation.org',
    RITUAL_WALLET_ADDRESS: '0x532F0dF0896F353d8C3DD8cc134e8129DA2a3948',
    WAKE_COST: 0.015
};

// Contract ABIs
const RITUAL_WALLET_ABI = [
    "function balanceOf(address account) external view returns (uint256)",
    "function depositFor(address account, uint256 lockBlocks) external payable"
];

const AGENT_ABI = [
    "function configured() external view returns (bool)",
    "function wakeMode() external view returns (uint8)"
];

// State
let provider = null;
let signer = null;
let userAddress = null;
let contractWallet = null;

// DOM Elements
const els = {
    connectBtn: document.getElementById('connectBtn'),
    connectText: document.getElementById('connectText'),
    walletInfo: document.getElementById('walletInfo'),
    walletAddress: document.getElementById('walletAddress'),
    walletBalance: document.getElementById('walletBalance'),
    agentAddress: document.getElementById('agentAddress'),
    agentStatus: document.getElementById('agentStatus'),
    agentBalance: document.getElementById('agentBalance'),
    agentConfigured: document.getElementById('agentConfigured'),
    agentWakeMode: document.getElementById('agentWakeMode'),
    agentWakesLeft: document.getElementById('agentWakesLeft'),
    fundAmount: document.getElementById('fundAmount'),
    lockBlocks: document.getElementById('lockBlocks'),
    fundBtn: document.getElementById('fundBtn'),
    fundBtnText: document.getElementById('fundBtnText'),
    fundSpinner: document.getElementById('fundSpinner'),
    txResult: document.getElementById('txResult'),
    txMessage: document.getElementById('txMessage'),
    txLink: document.getElementById('txLink'),
    txError: document.getElementById('txError'),
    txErrorMessage: document.getElementById('txErrorMessage')
};

// Initialize Ethers script dynamically
async function loadEthers() {
    return new Promise((resolve, reject) => {
        if (window.ethers) return resolve(window.ethers);
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/ethers/5.7.2/ethers.umd.min.js";
        script.onload = () => resolve(window.ethers);
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

// Connect Wallet
async function connectWallet() {
    if (!window.ethereum) {
        showError("Please install MetaMask or a compatible Web3 wallet.");
        return;
    }

    try {
        els.connectText.innerText = "Connecting...";
        
        await loadEthers();
        provider = new ethers.providers.Web3Provider(window.ethereum, "any");
        
        // Request accounts
        await provider.send("eth_requestAccounts", []);
        signer = provider.getSigner();
        userAddress = await signer.getAddress();

        // Ensure correct network
        const network = await provider.getNetwork();
        if (network.chainId !== 1979) {
            try {
                await window.ethereum.request({
                    method: 'wallet_switchEthereumChain',
                    params: [{ chainId: CONFIG.CHAIN_ID }],
                });
            } catch (switchError) {
                // This error code indicates that the chain has not been added to MetaMask.
                if (switchError.code === 4902) {
                    await window.ethereum.request({
                        method: 'wallet_addEthereumChain',
                        params: [
                            {
                                chainId: CONFIG.CHAIN_ID,
                                chainName: CONFIG.CHAIN_NAME,
                                rpcUrls: [CONFIG.RPC_URL],
                                nativeCurrency: {
                                    name: CONFIG.CURRENCY_SYMBOL,
                                    symbol: CONFIG.CURRENCY_SYMBOL,
                                    decimals: 18
                                },
                                blockExplorerUrls: [CONFIG.EXPLORER_URL]
                            }
                        ],
                    });
                } else {
                    throw switchError;
                }
            }
            // Re-initialize provider after network switch
            provider = new ethers.providers.Web3Provider(window.ethereum, "any");
            signer = provider.getSigner();
        }

        // Initialize contract instance
        contractWallet = new ethers.Contract(CONFIG.RITUAL_WALLET_ADDRESS, RITUAL_WALLET_ABI, signer);

        // Update UI
        updateWalletUI();
        updateFundButtonState();
        if (ethers.utils.isAddress(els.agentAddress.value)) {
            checkAgentStatus();
        }

        // Setup event listeners for account/network changes
        window.ethereum.on('accountsChanged', handleAccountsChanged);
        window.ethereum.on('chainChanged', () => window.location.reload());

    } catch (err) {
        console.error("Connection error:", err);
        showError(err.message || "Failed to connect wallet.");
        els.connectText.innerText = "Connect Wallet";
    }
}

async function updateWalletUI() {
    els.connectBtn.classList.add('connected');
    els.connectText.innerText = `${userAddress.substring(0, 6)}...${userAddress.substring(38)}`;
    
    els.walletInfo.classList.remove('hidden');
    els.walletAddress.innerText = userAddress;
    
    const balanceWei = await provider.getBalance(userAddress);
    const balanceEth = ethers.utils.formatEther(balanceWei);
    els.walletBalance.innerText = parseFloat(balanceEth).toFixed(4);
}

function handleAccountsChanged(accounts) {
    if (accounts.length === 0) {
        // Disconnected
        userAddress = null;
        signer = null;
        els.connectBtn.classList.remove('connected');
        els.connectText.innerText = "Connect Wallet";
        els.walletInfo.classList.add('hidden');
        updateFundButtonState();
    } else {
        userAddress = accounts[0];
        signer = provider.getSigner();
        updateWalletUI();
    }
}

// Quick amount buttons
function setAmount(val) {
    els.fundAmount.value = val;
    document.querySelectorAll('.quick-btn').forEach(btn => {
        btn.classList.toggle('active', parseFloat(btn.innerText) === val);
    });
}

// Agent address input handler
let checkTimeout = null;
function onAgentAddressChange() {
    clearTimeout(checkTimeout);
    
    const addr = els.agentAddress.value.trim();
    if (!addr || !ethers.utils.isAddress(addr)) {
        els.agentStatus.classList.add('hidden');
        updateFundButtonState();
        return;
    }

    if (userAddress) {
        // Debounce RPC calls
        checkTimeout = setTimeout(() => {
            checkAgentStatus();
        }, 500);
    }
}

async function checkAgentStatus() {
    if (!provider || !contractWallet) return;

    const agentAddr = els.agentAddress.value.trim();
    els.agentStatus.classList.remove('hidden');
    els.agentBalance.innerText = "Loading...";
    els.agentConfigured.innerText = "Loading...";
    els.agentWakeMode.innerText = "Loading...";
    els.agentWakesLeft.innerText = "Loading...";
    els.agentBalance.className = "status-value";
    els.agentConfigured.className = "status-value";
    els.agentWakeMode.className = "status-value";

    try {
        // Fetch balance from RitualWallet
        const balanceWei = await contractWallet.balanceOf(agentAddr);
        const balanceEth = ethers.utils.formatEther(balanceWei);
        const balFloat = parseFloat(balanceEth);
        
        els.agentBalance.innerText = `${balFloat.toFixed(4)} RITUAL`;
        if (balFloat < 0.1) els.agentBalance.classList.add('bad');
        else if (balFloat < 1.0) els.agentBalance.classList.add('warn');
        else els.agentBalance.classList.add('good');

        // Estimate wakes
        const wakes = Math.floor(balFloat / CONFIG.WAKE_COST);
        els.agentWakesLeft.innerText = `~${wakes} wakes`;

        // Fetch Agent contract status
        const agentContract = new ethers.Contract(agentAddr, AGENT_ABI, provider);
        
        try {
            const configured = await agentContract.configured();
            els.agentConfigured.innerText = configured ? "Yes" : "No";
            els.agentConfigured.classList.add(configured ? 'good' : 'bad');
        } catch (e) {
            els.agentConfigured.innerText = "Unknown / Error";
        }

        try {
            const wakeMode = await agentContract.wakeMode();
            if (wakeMode === 1) {
                els.agentWakeMode.innerText = "1 (Armed)";
                els.agentWakeMode.classList.add('good');
            } else if (wakeMode === 0) {
                els.agentWakeMode.innerText = "0 (Stopped)";
                els.agentWakeMode.classList.add('warn');
            } else {
                els.agentWakeMode.innerText = wakeMode;
            }
        } catch (e) {
            els.agentWakeMode.innerText = "Unknown / Error";
        }

        updateFundButtonState();

    } catch (err) {
        console.error("Status check failed:", err);
        els.agentBalance.innerText = "Error fetching balance";
        els.agentBalance.classList.add('bad');
    }
}

function updateFundButtonState() {
    const addr = els.agentAddress.value.trim();
    const isValidAddress = addr && ethers && ethers.utils.isAddress(addr);
    
    if (!userAddress) {
        els.fundBtn.disabled = true;
        els.fundBtnText.innerText = "Connect Wallet First";
    } else if (!isValidAddress) {
        els.fundBtn.disabled = true;
        els.fundBtnText.innerText = "Enter Valid Agent Address";
    } else {
        els.fundBtn.disabled = false;
        els.fundBtnText.innerText = "Deposit RITUAL";
    }
}

// Fund Agent Transaction
async function fundAgent() {
    if (!signer || !contractWallet) return;

    const agentAddr = els.agentAddress.value.trim();
    const amountStr = els.fundAmount.value.toString();
    const lockBlocksStr = els.lockBlocks.value.toString();

    if (!agentAddr || !amountStr || !lockBlocksStr) {
        showError("Please fill in all fields.");
        return;
    }

    try {
        hideAlerts();
        els.fundBtn.disabled = true;
        els.fundBtnText.innerText = "Confirm in Wallet...";
        els.fundSpinner.classList.remove('hidden');

        const amountWei = ethers.utils.parseEther(amountStr);
        const lockBlocks = parseInt(lockBlocksStr);

        // Call depositFor(address,uint256) payable
        const tx = await contractWallet.depositFor(agentAddr, lockBlocks, { value: amountWei });
        
        els.fundBtnText.innerText = "Transaction Pending...";
        console.log("TX Hash:", tx.hash);
        
        // Wait for confirmation
        const receipt = await tx.wait();
        
        showSuccess(`Successfully deposited ${amountStr} RITUAL!`, tx.hash);
        
        // Refresh balances
        updateWalletUI();
        checkAgentStatus();

    } catch (err) {
        console.error("Funding error:", err);
        // Clean up metamask error messages
        let msg = err.message;
        if (err.code === 'ACTION_REJECTED' || (err.info && err.info.error && err.info.error.code === 4001)) {
            msg = "Transaction rejected by user.";
        } else if (err.data && err.data.message) {
            msg = err.data.message;
        } else if (err.error && err.error.message) {
             msg = err.error.message;
        }
        showError(msg);
    } finally {
        els.fundSpinner.classList.add('hidden');
        updateFundButtonState(); // Restores button text
    }
}

// UI Helpers
function hideAlerts() {
    els.txResult.classList.add('hidden');
    els.txError.classList.add('hidden');
}

function showSuccess(msg, hash) {
    els.txError.classList.add('hidden');
    els.txResult.classList.remove('hidden');
    els.txMessage.innerText = msg;
    if (hash) {
        els.txLink.href = `${CONFIG.EXPLORER_URL}/tx/${hash}`;
        els.txLink.classList.remove('hidden');
    } else {
        els.txLink.classList.add('hidden');
    }
}

function showError(msg) {
    els.txResult.classList.add('hidden');
    els.txError.classList.remove('hidden');
    els.txErrorMessage.innerText = msg;
}
